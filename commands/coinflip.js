
import {  SlashCommandBuilder, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle , MessageFlags } from 'discord.js';
import { getUserBalances, setUserBalances, addUserIfNotExists, getCurrentMultiplier, hasGuaranteedWin, useGuaranteedWin } from '../db.js';
import { logGamblingCommand, safeInteractionUpdate } from '../util/selectiveLogging.js';

export const data = new SlashCommandBuilder()
  .setName('coinflip')
  .setDescription('Жребий паутины: поставь на паука, паутину или острую нить.')
  .addIntegerOption(option =>
    option.setName('bet')
      .setDescription('Сумма ставки')
      .setRequired(true)
  );



async function playCoinflipRound(interaction, config, bet, moneda, minBet, maxBet, userId, headstailsPayout = 2, edgePayout = 15) {
  const balances = await getUserBalances(userId);
  const embed = new EmbedBuilder()
    .setTitle('🕸️ Жребий паутины')
    .setColor(0x1a1a2e)
    .setDescription(`Выбери сторону и поставь **${bet} ${moneda}**!`)
    .addFields(
      { name: 'Стороны', value: '🕷️ Паук (x2)\n🕸️ Паутина (x2)\n🧵 Нить (x15)', inline: false },
      { name: 'В руках', value: `${balances.hand} ${moneda}`, inline: true }
    )
    .setFooter({ text: 'Выбери сторону ниже.' });
  const buttons = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('heads').setLabel('Паук').setStyle(ButtonStyle.Primary).setEmoji('🕷️'),
    new ButtonBuilder().setCustomId('tails').setLabel('Паутина').setStyle(ButtonStyle.Primary).setEmoji('🕸️'),
    new ButtonBuilder().setCustomId('edge').setLabel('Нить').setStyle(ButtonStyle.Secondary).setEmoji('🧵')
  );
  // Всегда обычный reply — без editReply без defer
  await interaction.reply({ embeds: [embed], components: [buttons] });

  const filter = i => i.user.id === userId && ['heads', 'tails', 'edge'].includes(i.customId);
  const collector = interaction.channel.createMessageComponentCollector({ filter, time: 30000, max: 1 });
  collector.on('collect', async i => {
    // Проверяем гарантированную победу
    const hasGuaranteed = await hasGuaranteedWin(userId);
    
    // Определяем результат: паук/паутина по 49,5%, нить 1%
    const roll = Math.random();
    let result, resultEmoji, payout = 0, win = false;
    
    if (hasGuaranteed) {
      // Если есть гарантия победы — форсируем выигрыш
      result = i.customId;
      await useGuaranteedWin(userId);
    } else {
      // Обычный результат
      if (roll < 0.495) {
        result = 'heads';
      } else if (roll < 0.99) {
        result = 'tails';
      } else {
        result = 'edge';
      }
    }
    
    // Подбираем эмодзи
    if (result === 'heads') resultEmoji = '🕷️';
    else if (result === 'tails') resultEmoji = '🕸️';
    else resultEmoji = '🧵';
    
    if (i.customId === result) {
      win = true;
      payout = result === 'edge' ? bet * edgePayout : bet * headstailsPayout;
    }
    
    // Применяем множители при победе
    const multiplier = await getCurrentMultiplier(userId);
    if (win && multiplier > 1) {
      payout = Math.floor(payout * multiplier);
    }
    
    let newHand = balances.hand;
    if (win) {
      newHand += payout - bet;
    } else {
      newHand -= bet;
    }
    await setUserBalances(userId, newHand, balances.bank);
    
    // Лог команды
    await logGamblingCommand(interaction.user, 'coinflip', {
      amount: `${bet} ${moneda}`,
      result: `${win ? 'WON' : 'LOST'} - Choice: ${i.customId} | Coin: ${result} | Payout: ${win ? payout - bet : -bet}`,
      additional: hasGuaranteed ? 'Used Lucky Ticket' : undefined
    });
    
    const resultEmbed = new EmbedBuilder()
      .setTitle('🕸️ Итог жребия')
      .setColor(win ? 0x00e676 : 0xe74c3c)
      .setDescription(`Ты поставил на **${ruSide(i.customId)}**. Жребий выпал на **${ruSide(result).toUpperCase()}** ${resultEmoji}${hasGuaranteed ? '\n\n🎫 **Счастливый билет** гарантировал тебе победу!' : ''}`)
      .addFields(
        { name: 'Добыча', value: win ? `+${payout - bet} ${moneda}${multiplier > 1 ? ` (${multiplier}x буст!)` : ''}` : `-${bet} ${moneda}`, inline: true },
        { name: 'Теперь в руках', value: `${newHand} ${moneda}`, inline: true }
      )
      .setFooter({ text: win ? 'Паутина к тебе благосклонна!' : 'Добыча ускользнула — попробуй снова!' });
    // Кнопки «сыграть ещё» и «закончить»
    const againButtons = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('playagain').setLabel('Играть ещё').setStyle(ButtonStyle.Success),
      new ButtonBuilder().setCustomId('end').setLabel('Закончить').setStyle(ButtonStyle.Danger)
    );
    await safeInteractionUpdate(i, { embeds: [resultEmbed], components: [againButtons] });

    // Сборщик для повторной игры
    const againFilter = btn => btn.user.id === userId && ['playagain', 'end'].includes(btn.customId);
    const againCollector = i.channel.createMessageComponentCollector({ filter: againFilter, time: 30000, max: 1 });
    againCollector.on('collect', async btn => {
      if (btn.customId === 'playagain') {
        await playCoinflipRound(btn, config, bet, moneda, minBet, maxBet, userId, headstailsPayout, edgePayout);
      } else if (btn.customId === 'end') {
        // Отключаем кнопки
        const disabled = new ActionRowBuilder().addComponents(
          new ButtonBuilder().setCustomId('playagain').setLabel('Играть ещё').setStyle(ButtonStyle.Success).setDisabled(true),
          new ButtonBuilder().setCustomId('end').setLabel('Закончить').setStyle(ButtonStyle.Danger).setDisabled(true)
        );
        await safeInteractionUpdate(btn, { components: [disabled] });
      }
    });
  });
}

export async function execute(interaction, config) {
  const userId = interaction.user.id;
  const bet = interaction.options.getInteger('bet');
  const moneda = config.casino?.moneda || '🪙';
  const minBet = config.coinflip?.minBet ?? 10;
  const maxBet = config.coinflip?.maxBet ?? 100000;
  const headstailsPayout = config.coinflip?.payouts?.heads_tails ?? 2;
  const edgePayout = config.coinflip?.payouts?.edge ?? 15;
  await addUserIfNotExists(userId);
  const balances = await getUserBalances(userId);
  if (bet < minBet) {
    return interaction.reply({ content: `Минимальная ставка — ${minBet} ${moneda}.`, flags: MessageFlags.Ephemeral });
  }
  if (bet > maxBet) {
    return interaction.reply({ content: `Максимальная ставка — ${maxBet} ${moneda}.`, flags: MessageFlags.Ephemeral });
  }
  if (balances.hand < bet) {
    return interaction.reply({ content: 'Недостаточно средств на руках.', flags: MessageFlags.Ephemeral });
  }
  await playCoinflipRound(interaction, config, bet, moneda, minBet, maxBet, userId, headstailsPayout, edgePayout);
}
function ruSide(value) {
  const sides = { heads: 'Паук', tails: 'Паутина', edge: 'Нить' };
  return sides[value] || value;
}
