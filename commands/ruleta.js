import {  SlashCommandBuilder, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, ModalBuilder, TextInputBuilder, TextInputStyle , MessageFlags } from 'discord.js';
import { getUserBalances, setUserBalances, addUserIfNotExists, getCurrentMultiplier, hasGuaranteedWin, useGuaranteedWin, getActiveEffects } from '../db.js';
import { logGamblingCommand } from '../util/selectiveLogging.js';

export const data = new SlashCommandBuilder()
  .setName('roulette')
  .setDescription('Колесо Логова: классические ставки на нити удачи.');

export async function execute(interaction, config, client) {
  const userId = interaction.user.id;
  const moneda = config.casino?.moneda || '🪙';
  const minBet = config.roulette?.minBet || 10;
  const maxBet = config.roulette?.maxBet || 10000;
  
  await addUserIfNotExists(userId);
  const balances = await getUserBalances(userId);

  // Проверяем, хватает ли денег
  if (balances.hand < minBet) {
    return interaction.reply({
      embeds: [
        new EmbedBuilder()
          .setTitle('🕸️ Добычи не хватает')
          .setDescription(`Нужно как минимум ${minBet} ${moneda} на руках, чтобы крутить Колесо Логова!\n\nТвой текущий баланс на руках: ${balances.hand} ${moneda}`)
          .setColor(0xe74c3c)
      ],
      flags: MessageFlags.Ephemeral
    });
  }

  // Проверяем активные эффекты
  const activeEffects = await getActiveEffects(userId);
  const currentMultiplier = await getCurrentMultiplier(userId);
  const hasGuaranteed = await hasGuaranteedWin(userId);
  
  console.log(`User ${userId} starting roulette: multiplier=${currentMultiplier}, effects=${activeEffects.length}, guaranteed=${hasGuaranteed}`);

  // Embed выбора ставки
  let description = 'Выбери тип ставки, а затем введи сумму в появившемся окне.';
  
  if (currentMultiplier > 1) {
    description += `\n\n🕸️ **Множитель ${currentMultiplier}x активен** — твоя добыча будет увеличена!`;
  }
  
  if (hasGuaranteed) {
    description += `\n\n✨ **Счастливый билет активен** — следующая ставка гарантированно принесёт добычу!`;
  }
  


  const embed = new EmbedBuilder()
    .setTitle('🕸️ Колесо Логова')
    .setDescription(description)
    .setColor(currentMultiplier > 1 ? 0xf39c12 : 0x1a1a2e)
    .addFields(
      { name: 'На руках', value: `${balances.hand.toLocaleString('ru-RU')} ${moneda}`, inline: true },
      { name: 'Минимальная ставка', value: `${minBet.toLocaleString('ru-RU')} ${moneda}`, inline: true },
      { name: 'Максимальная ставка', value: `${maxBet.toLocaleString('ru-RU')} ${moneda}`, inline: true }
    );

  // Кнопки ставок
  const row1 = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('bet_red').setLabel('🩸 Алые нити (2:1)').setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId('bet_black').setLabel('🕸️ Полночные нити (2:1)').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId('bet_odd').setLabel('Нечётная нить (2:1)').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('bet_even').setLabel('Чётная нить (2:1)').setStyle(ButtonStyle.Secondary)
  );
  const row2 = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('bet_1_18').setLabel('Младшие 1-18 (2:1)').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('bet_19_36').setLabel('Старшие 19-36 (2:1)').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('bet_green').setLabel('🥚 Сердце Логова — 0 (36:1)').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId('bet_number').setLabel('Одно число (36:1)').setStyle(ButtonStyle.Primary)
  );

  await interaction.reply({ embeds: [embed], components: [row1, row2] });

  // Сборщик для обработки кнопок
  const collector = interaction.channel.createMessageComponentCollector({
    filter: i => i.user.id === userId,
    time: 60000,
    max: 1
  });

  collector.on('collect', async i => {
    try {
      const betType = i.customId.replace('bet_', '');
      
      // Создаём модальное окно по типу ставки
      let modal;
      
      if (betType === 'number') {
        modal = new ModalBuilder()
          .setCustomId('roulette_number_modal')
          .setTitle('Ставка на число')
          .addComponents(
            new ActionRowBuilder().addComponents(
              new TextInputBuilder()
                .setCustomId('number')
                .setLabel('Число (0-36)')
                .setStyle(TextInputStyle.Short)
                .setPlaceholder('Введи число от 0 до 36')
                .setRequired(true)
                .setMaxLength(2)
            ),
            new ActionRowBuilder().addComponents(
              new TextInputBuilder()
                .setCustomId('bet_amount')
                .setLabel(`Сумма ставки (${minBet}-${maxBet} ${moneda})`)
                .setStyle(TextInputStyle.Short)
                .setPlaceholder(`Например: ${minBet}`)
                .setRequired(true)
            )
          );
      } else {
        const betTypeLabels = {
          red: '🩸 Алые нити',
          black: '🕸️ Полночные нити', 
          odd: 'Нечётные числа',
          even: 'Чётные числа',
          '1_18': 'Младшие (1-18)',
          '19_36': 'Старшие (19-36)',
          green: '🥚 Сердце Логова (0)'
        };
        
        modal = new ModalBuilder()
          .setCustomId(`roulette_${betType}_modal`)
          .setTitle(`Ставка: ${betTypeLabels[betType]}`)
          .addComponents(
            new ActionRowBuilder().addComponents(
              new TextInputBuilder()
                .setCustomId('bet_amount')
                .setLabel(`Сумма ставки (${minBet}-${maxBet} ${moneda})`)
                .setStyle(TextInputStyle.Short)
                .setPlaceholder(`Например: ${minBet}`)
                .setRequired(true)
            )
          );
      }
      
      await i.showModal(modal);
      
      // Обрабатываем ответ из модального окна
      try {
        const modalSubmit = await i.awaitModalSubmit({
          filter: m => m.user.id === userId && m.customId.startsWith('roulette_'),
          time: 60000
        });
        
        await processRouletteBet(modalSubmit, betType, config);
        
      } catch (error) {
        console.error('Modal submission timeout or error:', error);
      }
      
    } catch (error) {
      console.error('Error handling roulette button:', error);
      if (!i.replied && !i.deferred) {
        await i.reply({ 
          content: 'Сеть дрогнула при обработке ставки. Попробуй ещё раз.', 
          flags: MessageFlags.Ephemeral 
        });
      }
    }
  });

  collector.on('end', async () => {
    // Отключаем кнопки по истечении времени
    try {
      const disabledRow1 = ActionRowBuilder.from(row1);
      const disabledRow2 = ActionRowBuilder.from(row2);
      
      disabledRow1.components.forEach(button => button.setDisabled(true));
      disabledRow2.components.forEach(button => button.setDisabled(true));
      
      const timeoutEmbed = new EmbedBuilder()
        .setTitle('🕸️ Колесо остановилось — время вышло')
        .setDescription('Сеть распустилась. Используй `/roulette` снова, чтобы крутить колесо.')
        .setColor(0x95a5a6);
      
      await interaction.editReply({ 
        embeds: [timeoutEmbed], 
        components: [disabledRow1, disabledRow2] 
      });
    } catch (error) {
      // Игнорируем ошибки, если сообщение уже не существует
    }
  });

}
async function processRouletteBet(modalSubmit, betType, config) {
  const userId = modalSubmit.user.id;
  const moneda = config.casino?.moneda || '🪙';
  const minBet = config.roulette?.minBet || 10;
  const maxBet = config.roulette?.maxBet || 10000;

  try {
    // Получаем значения из модального окна
    let betNumber = null;
    let betAmount;
    
    if (betType === 'number') {
      const numberInput = modalSubmit.fields.getTextInputValue('number');
      betNumber = parseInt(numberInput);
      betAmount = parseInt(modalSubmit.fields.getTextInputValue('bet_amount'));
      
      // Проверяем число
      if (isNaN(betNumber) || betNumber < 0 || betNumber > 36) {
        return modalSubmit.reply({
          content: `❌ Неверное число! Введи число от 0 до 36.`,
          flags: MessageFlags.Ephemeral
        });
      }
    } else {
      betAmount = parseInt(modalSubmit.fields.getTextInputValue('bet_amount'));
    }

    // Проверяем сумму ставки
    if (isNaN(betAmount) || betAmount < minBet || betAmount > maxBet) {
      return modalSubmit.reply({
        content: `❌ Неверная сумма ставки! Должно быть от ${minBet} до ${maxBet} ${moneda}.`,
        flags: MessageFlags.Ephemeral
      });
    }

    // Проверяем баланс
    const currentBalances = await getUserBalances(userId);
    if (currentBalances.hand < betAmount) {
      return modalSubmit.reply({
        content: `❌ Добычи не хватает! Нужно ${betAmount} ${moneda}, а на руках только ${currentBalances.hand} ${moneda}.`,
        flags: MessageFlags.Ephemeral
      });
    }

    // Крутим колесо
    const result = spinRoulette();
    let win = false;
    let payout = 0;
    let desc = '';

    // Определяем, выиграл ли игрок
    switch (betType) {
      case 'red':
        win = result.color === 'red';
        payout = win ? betAmount * 2 : 0;
        desc = '🩸 Алые нити';
        break;
      case 'black':
        win = result.color === 'black';
        payout = win ? betAmount * 2 : 0;
        desc = '🕸️ Полночные нити';
        break;
      case 'odd':
        win = result.number > 0 && result.number % 2 === 1;
        payout = win ? betAmount * 2 : 0;
        desc = 'Нечётная нить';
        break;
      case 'even':
        win = result.number > 0 && result.number % 2 === 0;
        payout = win ? betAmount * 2 : 0;
        desc = 'Чётная нить';
        break;
      case '1_18':
        win = result.number >= 1 && result.number <= 18;
        payout = win ? betAmount * 2 : 0;
        desc = 'Младшие нити (1-18)';
        break;
      case '19_36':
        win = result.number >= 19 && result.number <= 36;
        payout = win ? betAmount * 2 : 0;
        desc = 'Старшие нити (19-36)';
        break;
      case 'green':
        win = result.number === 0;
        payout = win ? betAmount * 36 : 0;
        desc = '🥚 Сердце Логова (0)';
        break;
      case 'number':
        win = result.number === betNumber;
        payout = win ? betAmount * 36 : 0;
        desc = `Число ${betNumber}`;
        break;
    }

    // Проверяем гарантированную победу
    const hasGuaranteed = await hasGuaranteedWin(userId);
    if (hasGuaranteed && !win) {
      win = true;
      // Даём минимальную выплату, чтобы это была победа
      switch (betType) {
        case 'red': case 'black': case 'odd': case 'even': case '1_18': case '19_36':
          payout = betAmount * 2;
          break;
        case 'green': case 'number':
          payout = betAmount * 36;
          break;
      }
      await useGuaranteedWin(userId);
    }

    // Применяем множители при победе
    let multiplierApplied = false;
    if (win && payout > betAmount) {
      const multiplier = await getCurrentMultiplier(userId);
      console.log(`Checking multiplier: ${multiplier} for user ${userId}`);
      
      if (multiplier > 1) {
        const originalWinnings = payout - betAmount;
        const multipliedWinnings = Math.floor(originalWinnings * multiplier);
        const oldPayout = payout;
        payout = multipliedWinnings + betAmount;
        multiplierApplied = true;
        console.log(`Roulette multiplier applied: Bet=${betAmount}, Original payout=${oldPayout}, New payout=${payout}, Multiplier=${multiplier}x`);
      } else {
        console.log(`No multiplier to apply (multiplier: ${multiplier})`);
      }
    } else {
      console.log(`Multiplier check skipped: win=${win}, payout=${payout}, betAmount=${betAmount}`);
    }

    // Обновляем баланс
    let newBalance = currentBalances.hand;
    if (win) {
      newBalance = newBalance - betAmount + payout;
    } else {
      newBalance = newBalance - betAmount;
    }
    
    await setUserBalances(userId, newBalance, currentBalances.bank);

    // Лог результата
    await logGamblingCommand(modalSubmit.user, 'roulette', {
      amount: `${betAmount} ${moneda}`,
      result: `${win ? 'WON' : 'LOST'} - Ball: ${result.number} ${result.color === 'red' ? '🔴' : result.color === 'black' ? '⚫' : '🟢'}`,
      additional: `Bet: ${desc} | ${win ? `Payout: +${payout - betAmount}` : `Lost: -${betAmount}`}${hasGuaranteed ? ' | Lucky Ticket used' : ''}`
    });

    // Создаём embed результата
    const resultEmbed = new EmbedBuilder()
      .setTitle('🕸️ Колесо Логова остановилось')
      .setDescription(`Нить натянулась на **${result.number}** ${result.color === 'red' ? '🔴' : result.color === 'black' ? '⚫' : '🟢'}`)
      .addFields(
        { name: 'Твоя ставка', value: `${desc} — ${betAmount.toLocaleString('ru-RU')} ${moneda}`, inline: true },
        { name: 'Итог охоты', value: win ? `🥩 ПОБЕДА! +${(payout - betAmount).toLocaleString('ru-RU')} ${moneda}` : `🪤 Добыча ускользнула: -${betAmount.toLocaleString('ru-RU')} ${moneda}`, inline: true },
        { name: 'Теперь на руках', value: `${newBalance.toLocaleString('ru-RU')} ${moneda}`, inline: true }
      )
      .setColor(win ? 0x27ae60 : 0xe74c3c)
      .setTimestamp();

    // Добавляем информацию о множителях и эффектах
    if (win && multiplierApplied) {
      const multiplier = await getCurrentMultiplier(userId);
      resultEmbed.addFields({
        name: '🕸️ Бонус множителя',
        value: `Добыча увеличена на ${multiplier}x!`,
        inline: true
      });
    }

    if (hasGuaranteed && win) {
      resultEmbed.setFooter({ text: '✨ Использован Счастливый билет — паутина сжалилась!' });
    } else if (multiplierApplied) {
      resultEmbed.setFooter({ text: '🕸️ Множитель примотал добычу к тебе!' });
    }

    await modalSubmit.reply({ embeds: [resultEmbed] });

  } catch (error) {
    console.error('Error processing roulette bet:', error);
    if (!modalSubmit.replied && !modalSubmit.deferred) {
      await modalSubmit.reply({
        content: '❌ Паутина порвалась при обработке ставки. Попробуй ещё раз.',
        flags: MessageFlags.Ephemeral
      });
    }
  }
}

function spinRoulette() {
  const number = Math.floor(Math.random() * 37); // 0-36
  let color = 'green';
  
  if (number > 0) {
    // Красные числа: 1,3,5,7,9,12,14,16,18,19,21,23,25,27,30,32,34,36
    const redNumbers = [1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36];
    color = redNumbers.includes(number) ? 'red' : 'black';
  }
  
  return { number, color };
}
