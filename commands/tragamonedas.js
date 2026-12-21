import {  SlashCommandBuilder, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, ModalBuilder, TextInputBuilder, TextInputStyle, InteractionType , MessageFlags } from 'discord.js';
import { getUserBalances, setUserBalances, addUserIfNotExists, getCurrentMultiplier } from '../db.js';
import { logGamblingCommand } from '../util/selectiveLogging.js';

export const data = new SlashCommandBuilder()
  .setName('slots')
  .setDescription('Кокон-машина Логова: крути коконы и лови добычу.')
  .addIntegerOption(option =>
    option.setName('bet')
      .setDescription('Сумма ставки')
      .setRequired(true)
  );


export async function execute(interaction, config) {
  const userId = interaction.user.id;
  const moneda = config.casino?.moneda || '🪙';
  const minBet = config.slots?.minBet ?? 10;
  const maxBet = config.slots?.maxBet ?? 100000;
  const jackpotMultiplier = config.slots?.payouts?.jackpot ?? 10;
  const pairMultiplier = config.slots?.payouts?.pair ?? 2;
  let bet = interaction.options.getInteger('bet');
  await addUserIfNotExists(userId);
  let balances = await getUserBalances(userId);
  if (bet < minBet) {
    return interaction.reply({ content: `Минимальная ставка — ${minBet} ${moneda}.`, flags: MessageFlags.Ephemeral });
  }
  if (bet > maxBet) {
    return interaction.reply({ content: `Максимальная ставка — ${maxBet} ${moneda}.`, flags: MessageFlags.Ephemeral });
  }
  if (balances.hand < bet) {
    return interaction.reply({ content: 'Недостаточно средств на руках.', flags: MessageFlags.Ephemeral });
  }

  // Символы кокон-машины
  const symbols = ['🕸️', '🕷️', '🥚', '🥩', '🧵', '🦴'];
  const getRow = () => Array.from({ length: 3 }, () => symbols[Math.floor(Math.random() * symbols.length)]);

  async function playSpin(i, betAmount, jackpotMult = jackpotMultiplier, pairMult = pairMultiplier) {
    try {
      balances = await getUserBalances(userId);
      if (balances.hand < betAmount) {
        return i.update({ content: 'Недостаточно средств на руках.', embeds: [], components: [] });
      }
      const row = getRow();
      let payout = 0;
      let winType = '';
      if (row[0] === row[1] && row[1] === row[2]) {
        payout = betAmount * jackpotMult;
        winType = 'ЗОЛОТОЙ КОКОН!';
      } else if (row[0] === row[1] || row[1] === row[2] || row[0] === row[2]) {
        payout = betAmount * pairMult;
        winType = 'Пара в сетях!';
      }
      let newHand = balances.hand;
      let winnings = 0;
      
      if (payout > 0) {
        winnings = payout - betAmount;
        
        // Применяем множители при выигрыше
        const multiplier = await getCurrentMultiplier(userId);
        if (multiplier > 1) {
          winnings = Math.floor(winnings * multiplier);
          payout = winnings + betAmount;
        }
        
        newHand += winnings;
      } else {
        newHand -= betAmount;
        winnings = -betAmount;
      }
      await setUserBalances(userId, newHand, balances.bank);
      const embed = new EmbedBuilder()
        .setTitle('🕸️ Кокон-машина')
        .setColor(payout > 0 ? 0xf1c40f : 0x1a1a2e)
        .setDescription(`**${row.join(' | ')}**`)
        .addFields(
          { name: 'Итог охоты', value: payout > 0 ? `Добыча твоя: +${payout.toLocaleString('ru-RU')} ${moneda} (${winType})` : `Добыча ускользнула: -${betAmount.toLocaleString('ru-RU')} ${moneda}`, inline: true },
          { name: 'Теперь в руках', value: `${newHand.toLocaleString('ru-RU')} ${moneda}`, inline: true }
        )
        .setFooter({ text: payout > 0 ? 'Паутина к тебе благосклонна!' : 'Добыча ускользнула — крути снова!' });
      const buttons = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('spin').setLabel('Крутить ещё').setStyle(ButtonStyle.Success).setEmoji('🕸️'),
        new ButtonBuilder().setCustomId('changebet').setLabel('Сменить ставку').setStyle(ButtonStyle.Primary).setEmoji('🩸'),
        new ButtonBuilder().setCustomId('end').setLabel('Закончить').setStyle(ButtonStyle.Danger).setEmoji('🏳️')
      );
      // Проверяем, можно ли ответить, перед обновлением
      if (!i.replied && !i.deferred) {
        await i.update({ embeds: [embed], components: [buttons], content: '' });
      }
    } catch (error) {
      console.error('Error in playSpin:', error);
      // Если взаимодействие истекло или уже обработано — ничего не делаем
      if (error.code === 10062 || error.code === 40060) return;
      try {
        await i.followUp({ content: 'Сеть дрогнула. Попробуй ещё раз.', flags: MessageFlags.Ephemeral });
      } catch (e) {
        console.error('Could not send follow-up message:', e);
      }
    }
  }

  // Первый спин
  const row = getRow();
  let payout = 0;
  let winType = '';
  let winnings = 0; // вынесено наверх — исправление бага оригинала
  let multiplier = 1;
  if (row[0] === row[1] && row[1] === row[2]) {
    payout = bet * jackpotMultiplier; // было захардкожено bet * 10 — теперь из конфига
    winType = 'ЗОЛОТОЙ КОКОН!';
  } else if (row[0] === row[1] || row[1] === row[2] || row[0] === row[2]) {
    payout = bet * pairMultiplier; // было захардкожено bet * 2 — теперь из конфига
    winType = 'Пара в сетях!';
  }
  let newHand = balances.hand;
  if (payout > 0) {
    winnings = payout - bet;
    
    // Применяем множители при выигрыше
    multiplier = await getCurrentMultiplier(userId);
    if (multiplier > 1) {
      winnings = Math.floor(winnings * multiplier);
      payout = winnings + bet;
    }
    
    newHand += winnings;
  } else {
    newHand -= bet;
  }
  await setUserBalances(userId, newHand, balances.bank);
  
  // Лог результата
  await logGamblingCommand(interaction.user, 'slots', {
    amount: `${bet} ${moneda}`,
    result: `${payout > 0 ? 'WON' : 'LOST'} - Symbols: ${row.join(' ')}`,
    additional: payout > 0 ? `Payout: +${winnings}${multiplier > 1 ? ` (${multiplier}x boost)` : ''}` : `Lost: -${bet}`
  });
  const embed = new EmbedBuilder()
    .setTitle('🕸️ Кокон-машина')
    .setColor(payout > 0 ? 0xf1c40f : 0x1a1a2e)
    .setDescription(`**${row.join(' | ')}**`)
    .addFields(
      { name: 'Итог охоты', value: payout > 0 ? `Добыча твоя: +${payout.toLocaleString('ru-RU')} ${moneda} (${winType})` : `Добыча ускользнула: -${bet.toLocaleString('ru-RU')} ${moneda}`, inline: true },
      { name: 'Теперь в руках', value: `${newHand.toLocaleString('ru-RU')} ${moneda}`, inline: true }
    )
    .setFooter({ text: payout > 0 ? 'Паутина к тебе благосклонна!' : 'Добыча ускользнула — крути снова!' });
  const buttons = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('spin').setLabel('Крутить ещё').setStyle(ButtonStyle.Success).setEmoji('🕸️'),
    new ButtonBuilder().setCustomId('changebet').setLabel('Сменить ставку').setStyle(ButtonStyle.Primary).setEmoji('🩸'),
    new ButtonBuilder().setCustomId('end').setLabel('Закончить').setStyle(ButtonStyle.Danger).setEmoji('🏳️')
  );
  await interaction.reply({ embeds: [embed], components: [buttons] });

  // Сборщик кнопок — увеличено до 10 минут
  const filter = i => i.user.id === userId;
  const collector = interaction.channel.createMessageComponentCollector({ filter, time: 600000 }); // 10 минут
  let currentBet = bet;
  
  collector.on('collect', async i => {
    try {
      // Проверяем, не обработано ли взаимодействие
      if (i.replied || i.deferred) return;
      
      if (i.customId === 'spin') {
        await playSpin(i, currentBet);
      } else if (i.customId === 'changebet') {
        // Показываем окно для новой ставки
        const modal = new ModalBuilder()
          .setCustomId(`slots_changebet_modal_${userId}_${Date.now()}`)
          .setTitle('Смена суммы ставки')
          .addComponents(
            new ActionRowBuilder().addComponents(
              new TextInputBuilder()
                .setCustomId('bet_amount')
                .setLabel('Введи новую сумму ставки')
                .setStyle(TextInputStyle.Short)
                .setPlaceholder(`${minBet} - ${maxBet}`)
                .setRequired(true)
            )
          );
        await i.showModal(modal);
        
        // Обрабатываем отправку окна сразу
        try {
          const modalInt = await i.awaitModalSubmit({ time: 60000 });
          const newBet = Number(modalInt.fields.getTextInputValue('bet_amount'));
          if (isNaN(newBet) || newBet < minBet || newBet > maxBet) {
            await modalInt.reply({ content: `Неверная ставка. Введи число от ${minBet} до ${maxBet}.`, flags: MessageFlags.Ephemeral });
            return;
          }
          currentBet = newBet;
          await playSpin(modalInt, currentBet);
        } catch (modalError) {
          console.error('Modal timeout or error:', modalError);
        }
      } else if (i.customId === 'end') {
        // Отключаем кнопки, но оставляем embed
        const disabledButtons = new ActionRowBuilder().addComponents(
          new ButtonBuilder().setCustomId('spin').setLabel('Крутить ещё').setStyle(ButtonStyle.Success).setDisabled(true),
          new ButtonBuilder().setCustomId('changebet').setLabel('Сменить ставку').setStyle(ButtonStyle.Primary).setDisabled(true),
          new ButtonBuilder().setCustomId('end').setLabel('Закончить').setStyle(ButtonStyle.Danger).setDisabled(true)
        );
        await i.update({ components: [disabledButtons] });
        collector.stop();
      }
    } catch (error) {
      console.error('Error handling button interaction:', error);
      if (error.code === 10062) return; // Взаимодействие истекло
      try {
        if (!i.replied && !i.deferred) {
          await i.reply({ content: 'Сеть дрогнула. Попробуй команду ещё раз.', flags: MessageFlags.Ephemeral });
        }
      } catch (e) {
        console.error('Could not reply to interaction:', e);
      }
    }
  });

  collector.on('end', async () => {
    try {
      // Отключаем все кнопки по завершении сборщика
      const disabledButtons = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('spin').setLabel('Крутить ещё').setStyle(ButtonStyle.Success).setDisabled(true),
        new ButtonBuilder().setCustomId('changebet').setLabel('Сменить ставку').setStyle(ButtonStyle.Primary).setDisabled(true),
        new ButtonBuilder().setCustomId('end').setLabel('Закончить').setStyle(ButtonStyle.Danger).setDisabled(true)
      );
      await interaction.editReply({ components: [disabledButtons] });
    } catch (error) {
      console.error('Error disabling buttons on collector end:', error);
    }
  });
}
