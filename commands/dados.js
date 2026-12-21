import {  SlashCommandBuilder, EmbedBuilder , MessageFlags } from 'discord.js';
import { getUserBalances, setUserBalances, addUserIfNotExists, getCurrentMultiplier, hasGuaranteedWin, useGuaranteedWin } from '../db.js';
import { logGamblingCommand } from '../util/selectiveLogging.js';

export const data = new SlashCommandBuilder()
  .setName('dice')
  .setDescription('Бросок костей Логова: поставь и узнаешь, чья нить прочнее.')
  .addIntegerOption(option =>
    option.setName('bet')
      .setDescription('Сумма ставки')
      .setRequired(true)
  );

export async function execute(interaction, config) {
  const userId = interaction.user.id;
  const bet = interaction.options.getInteger('bet');
  const moneda = config.casino?.moneda || '🪙';
  const minBet = config.dice?.minBet ?? 10;
  const maxBet = config.dice?.maxBet ?? 100000;
  const sixMultiplier = config.dice?.payouts?.six ?? 5;
  const fourFiveMultiplier = config.dice?.payouts?.four_five ?? 2;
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
  // Проверяем гарантированную победу
  const hasGuaranteed = await hasGuaranteedWin(userId);
  
  // Бросаем кости
  let dice;
  if (hasGuaranteed) {
    dice = 6; // Форсируем победу с максимальной выплатой
    await useGuaranteedWin(userId);
  } else {
    dice = Math.floor(Math.random() * 6) + 1;
  }
  
  let payout = 0;
  let resultText = '';
  if (dice === 6) {
    payout = bet * sixMultiplier;
    resultText = `🥩 Кость упала на **6**! Крупная добыча!`;
  } else if (dice === 4 || dice === 5) {
    payout = bet * fourFiveMultiplier;
    resultText = `🕸️ Кость упала на **${dice}**! Небольшая добыча!`;
  } else {
    resultText = `🪤 Кость упала на **${dice}**. Добыча ускользнула!`;
  }
  
  // Применяем множители при выигрыше
  const multiplier = await getCurrentMultiplier(userId);
  if (payout > 0 && multiplier > 1) {
    payout = Math.floor(payout * multiplier);
  }
  
  let newHand = balances.hand;
  if (payout > 0) {
    newHand += payout - bet;
  } else {
    newHand -= bet;
  }
  await setUserBalances(userId, newHand, balances.bank);
  
  // Лог результата
  await logGamblingCommand(interaction.user, 'dice', {
    amount: `${bet} ${moneda}`,
    result: `${payout > 0 ? 'WON' : 'LOST'} - Rolled: ${dice} | Payout: ${payout > 0 ? `+${payout - bet}` : `-${bet}`}`,
    additional: hasGuaranteed ? 'Used Lucky Ticket' : undefined
  });
  
  const embed = new EmbedBuilder()
    .setTitle('🎲 Кости Логова')
    .setColor(payout > 0 ? 0x00e676 : 0xe74c3c)
    .setDescription(`${resultText}${hasGuaranteed ? '\n\n🎫 **Счастливый билет** гарантировал тебе победу!' : ''}`)
    .addFields(
      { name: 'Выплаты', value: '6 = x5 | 4/5 = x2 | 1-3 = добыча уходит', inline: false },
      { name: 'Итог охоты', value: payout > 0 ? `Добыча твоя: +${payout.toLocaleString('ru-RU')} ${moneda}${multiplier > 1 ? ` (${multiplier}x буст!)` : ''}` : `Добыча ускользнула: -${bet.toLocaleString('ru-RU')} ${moneda}`, inline: true },
      { name: 'Теперь в руках', value: `${newHand.toLocaleString('ru-RU')} ${moneda}`, inline: true }
    )
    .setFooter({ text: payout > 0 ? 'Паутина к тебе благосклонна!' : 'Добыча ускользнула — брось ещё раз!' });
  await interaction.reply({ embeds: [embed] });
}

