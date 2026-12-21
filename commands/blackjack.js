import {  SlashCommandBuilder, EmbedBuilder, ButtonBuilder, ActionRowBuilder, ButtonStyle , MessageFlags } from 'discord.js';
import { getUserBalances, setUserBalances, addUserIfNotExists, getCurrentMultiplier } from '../db.js';
import { logGamblingCommand, safeInteractionUpdate } from '../util/selectiveLogging.js';

const DEALER_ID = 'house_dealer';

// Счёт Логова: сколько денег у паука-дилера
async function getDealerBalances(config) {
  const startBank = config?.dealerBank || 1000000;
  await addUserIfNotExists(DEALER_ID);
  const bal = await getUserBalances(DEALER_ID);
  // Дозаправка: казино не разоряется
  if ((bal.hand || 0) < startBank) {
    await setUserBalances(DEALER_ID, startBank, bal.bank || 0);
    return { hand: startBank, bank: bal.bank || 0 };
  }
  return bal;
}

const suits = ['♠️', '♥️', '♦️', '♣️'];
const values = [
  { name: 'A', val: 11 },
  { name: '2', val: 2 },
  { name: '3', val: 3 },
  { name: '4', val: 4 },
  { name: '5', val: 5 },
  { name: '6', val: 6 },
  { name: '7', val: 7 },
  { name: '8', val: 8 },
  { name: '9', val: 9 },
  { name: '10', val: 10 },
  { name: 'J', val: 10 },
  { name: 'Q', val: 10 },
  { name: 'K', val: 10 }
];

function createDeck() {
  const deck = [];
  for (const suit of suits) {
    for (const v of values) {
      deck.push({ name: v.name, suit, val: v.val });
    }
  }
  return deck;
}

function drawCard(deck) {
  const idx = Math.floor(Math.random() * deck.length);
  return deck.splice(idx, 1)[0];
}

function handValue(hand) {
  let value = hand.reduce((acc, c) => acc + c.val, 0);
  let aces = hand.filter(c => c.name === 'A').length;
  while (value > 21 && aces > 0) {
    value -= 10;
    aces--;
  }
  return value;
}

function handToString(hand) {
  return hand.map(c => `${c.name}${c.suit}`).join(' ');
}

function getCardEmoji(card) {
  const cardMap = {
    // Пики (♠️)
    'A♠️': '🂡', '2♠️': '🂢', '3♠️': '🂣', '4♠️': '🂤', '5♠️': '🂥', 
    '6♠️': '🂦', '7♠️': '🂧', '8♠️': '🂨', '9♠️': '🂩', '10♠️': '🂪',
    'J♠️': '🂫', 'Q♠️': '🂭', 'K♠️': '🂮',
    // Червы (♥️)
    'A♥️': '🂱', '2♥️': '🂲', '3♥️': '🂳', '4♥️': '🂴', '5♥️': '🂵',
    '6♥️': '🂶', '7♥️': '🂷', '8♥️': '🂸', '9♥️': '🂹', '10♥️': '🂺',
    'J♥️': '🂻', 'Q♥️': '🂽', 'K♥️': '🂾',
    // Бубны (♦️)
    'A♦️': '🃁', '2♦️': '🃂', '3♦️': '🃃', '4♦️': '🃄', '5♦️': '🃅',
    '6♦️': '🃆', '7♦️': '🃇', '8♦️': '🃈', '9♦️': '🃉', '10♦️': '🃊',
    'J♦️': '🃋', 'Q♦️': '🃍', 'K♦️': '🃎',
    // Трефы (♣️)
    'A♣️': '🃑', '2♣️': '🃒', '3♣️': '🃓', '4♣️': '🃔', '5♣️': '🃕',
    '6♣️': '🃖', '7♣️': '🃗', '8♣️': '🃘', '9♣️': '🃙', '10♣️': '🃚',
    'J♣️': '🃛', 'Q♣️': '🃝', 'K♣️': '🃞'
  };
  
  const cardKey = `${card.name}${card.suit}`;
  return cardMap[cardKey] || `${card.name}${card.suit}`;
}

function createCardVisualDisplay(hand, hideFirst = false) {
  if (!hand || hand.length === 0) return 'Нет карт';
  
  let cardDisplay = '';
  
  for (let i = 0; i < hand.length; i++) {
    if (i === 0 && hideFirst) {
      cardDisplay += '🎴 ';
    } else {
      const card = hand[i];
      cardDisplay += `${getCardEmoji(card)} `;
    }
  }
  
  return cardDisplay.trim();
}

function calculateGameStats(userBalances, bet, gameState, actualWinnings = 0) {
  const pocket = userBalances.hand;
  let sessionWinnings = actualWinnings;
  let net = 0;
  let potentialPayout = 0;
  
  if (gameState.gameStatus === 'won') {
    net = sessionWinnings;
  } else if (gameState.gameStatus === 'lost') {
    net = -bet;
  } else if (gameState.gameStatus === 'push') {
    net = 0;
  } else {
    potentialPayout = bet;
    net = 0;
  }
  
  return { pocket, sessionWinnings, net, potentialPayout, currentBet: bet };
}

function createGameEmbed(playerHand, dealerHand, gameState, playerName, bet, userBalances, hideDealerFirst = false, sessionWinnings = 0, moneda = '🪙', dealerMoney = null) {
  const playerValue = handValue(playerHand);
  const dealerValue = hideDealerFirst ? '?' : handValue(dealerHand);
  const stats = calculateGameStats(userBalances, bet, gameState, sessionWinnings);
  
  // Цветовая схема в зависимости от состояния игры
  let embedColor = '#1a1a2e'; // Глубокий ночной по умолчанию
  let tableTheme = '🕸️';
  
  if (gameState.gameStatus === 'won') {
    embedColor = '#0d7377';
    tableTheme = '🥩';
  } else if (gameState.gameStatus === 'lost') {
    embedColor = '#c73e1d';
    tableTheme = '🩸';
  } else if (gameState.gameStatus === 'push') {
    embedColor = '#f39c12';
    tableTheme = '🧵';
  }
  
  const embed = new EmbedBuilder()
    .setColor(embedColor)
    .setTitle(`${tableTheme} **БЛЭКДЖЕК ЛОГОВА** ${tableTheme}`)
    .setDescription(`**${playerName}** в паутине Логова`);

  // Панель охотника
  const balanceDisplay = `🕸️ **${stats.pocket.toLocaleString('ru-RU')}**`;
  const betDisplay = `🩸 **${stats.currentBet.toLocaleString('ru-RU')}**`;
  const netDisplay = stats.sessionWinnings >= 0 
    ? `🕸️ **+${stats.sessionWinnings.toLocaleString('ru-RU')}**`
    : `🪤 **${stats.sessionWinnings.toLocaleString('ru-RU')}**`;

  embed.addFields({
    name: '╭─────── **СЕТЬ** ───────╮',
    value: `\`\`\`
┌─ Баланс       ${balanceDisplay}
├─ Ставка       ${betDisplay}  
└─ За сессию    ${netDisplay}
\`\`\``,
    inline: false
  });

  // Игровой стол — деньги дилера видны всегда
  const dealerCardLine = createCardVisualDisplay(dealerHand, hideDealerFirst);
  const playerCardLine = createCardVisualDisplay(playerHand, false);
  
  const dealerValueText = dealerValue === '?' ? '**???**' : `**${dealerValue}**`;
  const playerValueText = `**${playerValue}**`;
  const dealerMoneyText = dealerMoney !== null ? `💀 В когтях: **${dealerMoney.toLocaleString('ru-RU')} ${moneda}**` : '';
  
  embed.addFields({
    name: '╭─────── **СТОЛ** ───────╮',
    value: `
🕳️ **ДИЛЕР**${dealerMoneyText ? ` • ${dealerMoneyText}` : ''}
${dealerCardLine}
**Сумма:** ${dealerValueText}

🕷️ **${playerName.toUpperCase()}**
${playerCardLine}
**Сумма:** ${playerValueText}
    `,
    inline: false
  });

  // Статус и результаты
  if (gameState.message) {
    let resultIcon = '🕸️';
    let resultColor = '';
    
    if (gameState.gameStatus === 'won') {
      resultIcon = '🥩';
      resultColor = '```diff\n+ ';
    } else if (gameState.gameStatus === 'lost') {
      resultIcon = '💥';
      resultColor = '```diff\n- ';
    } else if (gameState.gameStatus === 'push') {
      resultIcon = '🤝';
      resultColor = '```yaml\n';
    }
    
    embed.addFields({
      name: `${resultIcon} **ИТОГ ОХОТЫ**`,
      value: `${resultColor}${gameState.message}\n\`\`\``,
      inline: false
    });
  }

  // Динамичные описания состояний игры
  if (playerValue === 21 && playerHand.length === 2) {
    embed.setDescription(`**${playerName}** в паутине Логова\n\n🕸️ **БЛЭКДЖЕК!** 🕸️\n*Натуральные 21 — премиальная добыча!*`);
  } else if (playerValue > 21) {
    embed.setDescription(`**${playerName}** в паутине Логова\n\n💥 **ПЕРЕБОР!** 💥\n*Больше 21 — добыча уходит дилеру*`);
  } else if (gameState.gameActive) {
    embed.setDescription(`**${playerName}** в паутине Логова\n\n${tableTheme} **Твой ход** ${tableTheme}\n*Сделай следующий ход...*`);
  } else if (gameState.gameStatus === 'won') {
    embed.setDescription(`**${playerName}** в паутине Логова\n\n🏆 **ПОБЕДА!** 🏆\n*Выплата: ${sessionWinnings.toLocaleString('ru-RU')} ${moneda}*`);
  }

  // Паучий футер
  const tableNumber = Math.floor(Math.random() * 25) + 1;
  const timestamp = new Date().toLocaleTimeString('ru-RU', { 
    hour12: false, 
    timeZone: 'Asia/Novosibirsk' 
  });
  
  embed.setFooter({ 
    text: `🕸️ Стол Логова №${tableNumber} • Время: ${timestamp} • Минимальная ставка: 10 ${moneda}`
  });

  return embed;
}

function createGameButtons(gameState, canDouble = false, canSplit = false, bet = 0, moneda = '🪙') {
  const components = [];
  
  if (gameState.gameActive) {
    // Основные кнопки действий
    const primaryRow = new ActionRowBuilder()
      .addComponents(
        new ButtonBuilder()
          .setCustomId('hit')
          .setLabel('ЕЩЁ КАРТУ')
          .setStyle(ButtonStyle.Success)
          .setEmoji('🕷️'),
        new ButtonBuilder()
          .setCustomId('stand')
          .setLabel('ХВАТИТ')
          .setStyle(ButtonStyle.Secondary)
          .setEmoji('🕸️')
      );
    
    components.push(primaryRow);
    
    // Дополнительные опции
    const advancedButtons = [];
    
    if (canDouble) {
      advancedButtons.push(
        new ButtonBuilder()
          .setCustomId('double')
          .setLabel(`УДВОИТЬ • ${bet.toLocaleString('ru-RU')} ${moneda}`)
          .setStyle(ButtonStyle.Primary)
          .setEmoji('🧵')
      );
    }
    
    if (canSplit) {
      advancedButtons.push(
        new ButtonBuilder()
          .setCustomId('split')
          .setLabel('РАЗДЕЛИТЬ РУКУ')
          .setStyle(ButtonStyle.Primary)
          .setEmoji('🕸️')
      );
    }
    
    advancedButtons.push(
      new ButtonBuilder()
        .setCustomId('surrender')
        .setLabel('СДАТЬСЯ')
        .setStyle(ButtonStyle.Danger)
        .setEmoji('🏳️')
    );
    
    if (advancedButtons.length > 0) {
      const advancedRow = new ActionRowBuilder().addComponents(...advancedButtons);
      components.push(advancedRow);
    }
  }
  
  return components;
}

export const data = new SlashCommandBuilder()
  .setName('blackjack')
  .setDescription('Блэкджек Логова: против паука-дилера или дуэль с другим игроком!')
  .addIntegerOption(option =>
    option.setName('bet')
      .setDescription('Сумма ставки (мин: 10, макс: 10 000)')
      .setRequired(true)
      .setMinValue(10)
      .setMaxValue(10000)
  )
  .addUserOption(option =>
    option.setName('opponent')
      .setDescription('Вызвать другого игрока (необязательно)')
      .setRequired(false)
  );

export async function execute(interaction, config) {
  const userId = interaction.user.id;
  const bet = interaction.options.getInteger('bet');
  const opponent = interaction.options.getUser('opponent');

  const blackjackConfig = config?.blackjack || {};
  const minBet = blackjackConfig.minBet || 10;
  const maxBet = blackjackConfig.maxBet || 10000;
  const moneda = config?.casino?.moneda || '🪙';

  // Проверка суммы ставки
  if (bet < minBet || bet > maxBet) {
    return interaction.reply({
      content: `❌ Ставка должна быть от ${minBet.toLocaleString('ru-RU')} до ${maxBet.toLocaleString('ru-RU')} ${moneda}.`,
      flags: MessageFlags.Ephemeral
    });
  }

  // Добавляем игрока в базу, если его там нет
  await addUserIfNotExists(userId);
  const userBalances = await getUserBalances(userId);

  // Проверка баланса
  if (userBalances.hand < bet) {
    return interaction.reply({
      content: `❌ Недостаточно средств на руках! У тебя ${userBalances.hand.toLocaleString('ru-RU')} ${moneda}, а нужно ${bet.toLocaleString('ru-RU')} ${moneda}.`,
      flags: MessageFlags.Ephemeral
    });
  }

  // Режим PvP
  if (opponent) {
    if (opponent.id === userId) {
      return interaction.reply({
        content: '❌ Нельзя спутать собственную паутину — вызывай другого!',
        flags: MessageFlags.Ephemeral
      });
    }

    if (opponent.bot) {
      return interaction.reply({
        content: '❌ Боты не играют в паутине Логова!',
        flags: MessageFlags.Ephemeral
      });
    }

    // Система PvP-вызова
    const challengeEmbed = new EmbedBuilder()
      .setColor('#f39c12')
      .setTitle('🕸️ **ВЫЗОВ В ПАУТИНУ**')
      .setDescription(`\`\`\`diff
+ ${interaction.user.displayName} опутывает ${opponent.displayName} вызовом на блэкджек!
\`\`\``)
      .addFields(
        {
          name: '🩸 **Сумма ставки**',
          value: `${bet.toLocaleString('ru-RU')} ${moneda}`,
          inline: true
        },
        {
          name: '⏱️ **На размышление**',
          value: '60 секунд',
          inline: true
        }
      )
      .setFooter({ text: 'Прими или отклони вызов!' });

    const challengeButtons = new ActionRowBuilder()
      .addComponents(
        new ButtonBuilder()
          .setCustomId('accept_challenge')
          .setLabel('Принять ✅')
          .setStyle(ButtonStyle.Success),
        new ButtonBuilder()
          .setCustomId('decline_challenge')
          .setLabel('Отклонить ❌')
          .setStyle(ButtonStyle.Danger)
      );

    await interaction.reply({
      content: `${opponent}`,
      embeds: [challengeEmbed],
      components: [challengeButtons]
    });

    const filter = i => i.user.id === opponent.id && (i.customId === 'accept_challenge' || i.customId === 'decline_challenge');
    const collector = interaction.channel.createMessageComponentCollector({ filter, time: 60000 });

    collector.on('collect', async i => {
      if (i.customId === 'decline_challenge') {
        const declineEmbed = new EmbedBuilder()
          .setColor('#e74c3c')
          .setTitle('🚫 **Вызов отклонён**')
          .setDescription(`${opponent.displayName} выскальзнул из паутины — вызов отклонён.`);
        
        await safeInteractionUpdate(i, { embeds: [declineEmbed], components: [] });
        collector.stop();
      } else if (i.customId === 'accept_challenge') {
        await addUserIfNotExists(opponent.id);
        const opponentBalances = await getUserBalances(opponent.id);
        
        if (opponentBalances.hand < bet) {
          const content = `❌ У ${opponent.displayName} недостаточно средств! У него ${opponentBalances.hand.toLocaleString('ru-RU')} ${moneda}, а нужно ${bet.toLocaleString('ru-RU')} ${moneda}.`;
          await safeInteractionUpdate(i, { content, embeds: [], components: [] });
          collector.stop();
          return;
        }

        // Начинаем PvP-игру
        await i.deferUpdate();
        await startPvPBlackjack(interaction, interaction.user, opponent, bet, config);
      }
    });

    collector.on('end', (_, reason) => {
      if (reason === 'time') {
        safeInteractionUpdate(interaction, {
          content: '⏰ Время вызова истекло — добыча ускользнула.',
          embeds: [],
          components: []
        });
      }
    });
    
    return;
  }

  // Режим против казино — одиночная игра
  await playHouseGame(interaction, bet, userBalances, blackjackConfig, moneda);
}

async function playHouseGame(interaction, bet, userBalances, config, moneda) {
  const userId = interaction.user.id;
  const payout = config.payout || 2;
  const dealerStand = config.dealerStand || 17;

  // Счёт дилера
  const dealerBalances = await getDealerBalances(config);

  // Начало игры
  const deck = createDeck();
  const playerHand = [drawCard(deck), drawCard(deck)];
  const dealerHand = [drawCard(deck), drawCard(deck)];
  
  const playerValue = handValue(playerHand);
  const dealerValue = handValue(dealerHand);

  // Проверка натуральных блэкджеков
  const playerBlackjack = playerValue === 21;
  const dealerBlackjack = dealerValue === 21;

  let gameState = {
    gameActive: true,
    gameStatus: null,
    playerStatus: playerBlackjack ? 'Блэкджек!' : 'Играет',
    dealerStatus: 'Играет',
    message: null
  };

  // Обработка натуральных блэкджеков
  if (playerBlackjack && dealerBlackjack) {
    gameState.gameActive = false;
    gameState.gameStatus = 'push';
    gameState.dealerStatus = 'Блэкджек!';
    gameState.message = '+ Блэкджек у обоих! Ничья — ставка возвращена.';
  } else if (playerBlackjack) {
    gameState.gameActive = false;
    gameState.gameStatus = 'won';
    gameState.message = '+ БЛЭКДЖЕК! Ты опутал дилера натуральными 21!';
    
    const multiplier = await getCurrentMultiplier(userId);
    let winnings = Math.floor(bet * 1.5); // Блэкджек платит 3:2
    if (multiplier > 1) {
      winnings = Math.floor(winnings * multiplier);
    }
    
    await setUserBalances(userId, userBalances.hand + winnings, userBalances.bank);
    userBalances.hand += winnings;
    await setUserBalances(DEALER_ID, Math.max(0, dealerBalances.hand - winnings), dealerBalances.bank);
    
    // Лог выигрыша
    await logGamblingCommand(interaction.user, 'blackjack', {
      amount: `${bet} ${moneda}`,
      result: `BLACKJACK WON - Payout: +${winnings}`,
      additional: multiplier > 1 ? `${multiplier}x multiplier applied` : undefined
    });
  } else if (dealerBlackjack) {
    gameState.gameActive = false;
    gameState.gameStatus = 'lost';
    gameState.dealerStatus = 'Блэкджек!';
    gameState.message = '- У дилера блэкджек! Добыча ушла из сетей.';
    
    await setUserBalances(userId, userBalances.hand - bet, userBalances.bank);
    userBalances.hand -= bet;
    await setUserBalances(DEALER_ID, dealerBalances.hand + bet, dealerBalances.bank);
    
    // Лог проигрыша
    await logGamblingCommand(interaction.user, 'blackjack', {
      amount: `${bet} ${moneda}`,
      result: `DEALER BLACKJACK - Lost: -${bet}`,
      additional: 'Dealer natural blackjack'
    });
  }

  // Доступные действия
  const canDouble = playerHand.length === 2 && userBalances.hand >= bet * 2 && gameState.gameActive;
  const canSplit = playerHand.length === 2 && 
                   playerHand[0].name === playerHand[1].name && 
                   userBalances.hand >= bet * 2 && 
                   gameState.gameActive;

  const embed = createGameEmbed(
    playerHand, 
    dealerHand, 
    gameState, 
    interaction.user.displayName, 
    bet, 
    userBalances, 
    gameState.gameActive, // Скрываем первую карту дилера, пока игра идёт
    gameState.gameStatus === 'won' ? (playerBlackjack ? Math.floor(bet * 1.5) : bet) : 0,
    moneda,
    dealerBalances.hand
  );

  const buttonRows = createGameButtons(gameState, canDouble, canSplit, bet, moneda);
  const components = gameState.gameActive ? buttonRows : [];

  try {
    await interaction.reply({ embeds: [embed], components });
  } catch (error) {
    console.error('Error replying to interaction:', error);
    return;
  }

  // Если игра уже закончилась — выходим
  if (!gameState.gameActive) return;

  // Сборщик кнопок для продолжения игры
  const filter = i => i.user.id === userId;
  const collector = interaction.channel.createMessageComponentCollector({ filter, time: 60000 });

  collector.on('collect', async i => {
    if (!i.deferred && !i.replied) {
      await i.deferUpdate().catch(() => {});
    }
    
    try {
      if (i.customId === 'hit') {
        await handleHit(i, deck, playerHand, dealerHand, bet, userBalances, config, collector, moneda);
      } else if (i.customId === 'stand') {
        await handleStand(i, deck, playerHand, dealerHand, bet, userBalances, config, collector, moneda);
      } else if (i.customId === 'double') {
        await handleDouble(i, deck, playerHand, dealerHand, bet, userBalances, config, collector, moneda);
      } else if (i.customId === 'split') {
        await handleSplit(i, deck, playerHand, dealerHand, bet, userBalances, config, collector, moneda);
      } else if (i.customId === 'surrender') {
        await handleSurrender(i, playerHand, dealerHand, bet, userBalances, collector, moneda);
      }
    } catch (error) {
      console.error('Error handling blackjack action:', error);
      try {
        if (!i.replied && !i.deferred) {
          await i.reply({ content: '❌ Сеть дрогнула. Попробуй ещё раз.', flags: MessageFlags.Ephemeral });
        }
      } catch (replyError) {
        console.error('Error sending error message:', replyError);
      }
    }
  });

  collector.on('end', async (_, reason) => {
    if (reason === 'time') {
      await safeInteractionUpdate(interaction, {
        content: '⏰ Время вышло — сеть распустилась.',
        components: []
      });
    }
  });
}

async function handleHit(interaction, deck, playerHand, dealerHand, bet, userBalances, config, collector, moneda) {
  const userId = interaction.user.id;
  
  // Берём карту
  playerHand.push(drawCard(deck));
  const playerValue = handValue(playerHand);

  let gameState = {
    gameActive: true,
    gameStatus: null,
    playerStatus: 'Играет',
    dealerStatus: 'Играет',
    message: null
  };

  // Проверка перебора
  if (playerValue > 21) {
    gameState.gameActive = false;
    gameState.gameStatus = 'lost';
    gameState.playerStatus = 'Перебор!';
    gameState.message = '- Перебор! Добыча уходит пауку-дилеру.';
    
    await setUserBalances(userId, userBalances.hand - bet, userBalances.bank);
    userBalances.hand -= bet;
    const dealerBal = await getDealerBalances(config);
    await setUserBalances(DEALER_ID, dealerBal.hand + bet, dealerBal.bank);
    collector.stop();
  }

  const canDouble = playerHand.length === 2 && userBalances.hand >= bet * 2 && gameState.gameActive;
  const canSplit = false; // После взятия карты делить нельзя

  const dealerBalances = await getDealerBalances(config);

  const embed = createGameEmbed(
    playerHand, 
    dealerHand, 
    gameState, 
    interaction.user.displayName, 
    bet, 
    userBalances, 
    gameState.gameActive,
    gameState.gameStatus === 'lost' ? -bet : 0,
    moneda,
    dealerBalances.hand
  );

  const buttonRows = createGameButtons(gameState, canDouble, canSplit, bet, moneda);
  const components = gameState.gameActive ? buttonRows : [];

  await safeInteractionUpdate(interaction, { embeds: [embed], components });
}

async function handleStand(interaction, deck, playerHand, dealerHand, bet, userBalances, config, collector, moneda) {
  const userId = interaction.user.id;
  const payout = config.payout || 2;
  const dealerStand = config.dealerStand || 17;
  
  // Ход дилера
  while (handValue(dealerHand) < dealerStand) {
    dealerHand.push(drawCard(deck));
  }

  const playerValue = handValue(playerHand);
  const dealerValue = handValue(dealerHand);

  let gameState = {
    gameActive: false,
    gameStatus: null,
    playerStatus: 'Стоит',
    dealerStatus: dealerValue > 21 ? 'Перебор!' : 'Стоит',
    message: null
  };

  // Определяем победителя и считаем выигрыш
  let sessionWinnings = 0;
  const dealerBalances = await getDealerBalances(config);
  
  if (dealerValue > 21) {
    gameState.gameStatus = 'won';
    gameState.message = '+ Дилер запутался в собственных нитях! Ты победил!';
    
    const multiplier = await getCurrentMultiplier(userId);
    let winnings = bet * (payout - 1);
    if (multiplier > 1) {
      winnings = Math.floor(winnings * multiplier);
    }
    
    sessionWinnings = winnings;
    await setUserBalances(userId, userBalances.hand + winnings, userBalances.bank);
    userBalances.hand += winnings;
    await setUserBalances(DEALER_ID, Math.max(0, dealerBalances.hand - winnings), dealerBalances.bank);
    
    // Лог выигрыша при переборе дилера
    await logGamblingCommand(interaction.user, 'blackjack', {
      amount: `${bet} ${moneda}`,
      result: `DEALER BUST WON - Payout: +${winnings}`,
      additional: `Dealer: ${dealerValue} | Player: ${playerValue}`
    });
  } else if (playerValue > dealerValue) {
    gameState.gameStatus = 'won';
    gameState.message = `+ Ты победил! ${playerValue} против ${dealerValue}!`;
    
    const multiplier = await getCurrentMultiplier(userId);
    let winnings = bet * (payout - 1);
    if (multiplier > 1) {
      winnings = Math.floor(winnings * multiplier);
    }
    
    sessionWinnings = winnings;
    await setUserBalances(userId, userBalances.hand + winnings, userBalances.bank);
    userBalances.hand += winnings;
    await setUserBalances(DEALER_ID, Math.max(0, dealerBalances.hand - winnings), dealerBalances.bank);
    
    // Лог обычного выигрыша
    await logGamblingCommand(interaction.user, 'blackjack', {
      amount: `${bet} ${moneda}`,
      result: `WON - Payout: +${winnings}`,
      additional: `Player: ${playerValue} vs Dealer: ${dealerValue}${multiplier > 1 ? ` (\${multiplier}x boost)` : ''}`
    });
  } else if (playerValue === dealerValue) {
    gameState.gameStatus = 'push';
    gameState.message = '= Ничья! Ставка возвращена.';
    sessionWinnings = 0;
    
    // Лог ничьей
    await logGamblingCommand(interaction.user, 'blackjack', {
      amount: `${bet} ${moneda}`,
      result: `PUSH - Bet returned`,
      additional: `Both: ${playerValue} - Tie game`
    });
  } else {
    gameState.gameStatus = 'lost';
    gameState.message = `- Победа паука-дилера! ${dealerValue} против ${playerValue}.`;
    sessionWinnings = -bet;
    
    await setUserBalances(userId, userBalances.hand - bet, userBalances.bank);
    await setUserBalances(DEALER_ID, dealerBalances.hand + bet, dealerBalances.bank);
    
    // Лог обычного проигрыша
    await logGamblingCommand(interaction.user, 'blackjack', {
      amount: `${bet} ${moneda}`,
      result: `LOST - Lost: -${bet}`,
      additional: `Player: ${playerValue} vs Dealer: ${dealerValue}`
    });
    userBalances.hand -= bet;
  }

  const embed = createGameEmbed(
    playerHand, 
    dealerHand, 
    gameState, 
    interaction.user.displayName, 
    bet, 
    userBalances, 
    false, // Показываем все карты дилера
    sessionWinnings,
    moneda,
    dealerBalances.hand
  );

  await safeInteractionUpdate(interaction, { embeds: [embed], components: [] });
  collector.stop();
}

async function handleDouble(interaction, deck, playerHand, dealerHand, bet, userBalances, config, collector, moneda) {
  const userId = interaction.user.id;
  const payout = config.payout || 2;
  const dealerStand = config.dealerStand || 17;

  // Проверка возможности удвоения
  if (playerHand.length !== 2 || userBalances.hand < bet * 2) {
    await interaction.reply({
      content: '❌ Нельзя удвоить. Нужно ровно 2 карты и достаточный баланс.',
      flags: MessageFlags.Ephemeral
    });
    return;
  }

  // Удваиваем ставку и берём ровно одну карту
  playerHand.push(drawCard(deck));
  const playerValue = handValue(playerHand);

  let gameState = {
    gameActive: false,
    gameStatus: null,
    playerStatus: playerValue > 21 ? 'Перебор!' : 'Удвоил',
    dealerStatus: 'Играет',
    message: null
  };

  let sessionWinnings = 0;
  const dealerBalances = await getDealerBalances(config);
  
  if (playerValue > 21) {
    gameState.gameStatus = 'lost';
    gameState.message = '- Перебор при удвоении! Теряешь двойную ставку.';
    sessionWinnings = -bet * 2;
    
    await setUserBalances(userId, userBalances.hand - bet * 2, userBalances.bank);
    userBalances.hand -= bet * 2;
    await setUserBalances(DEALER_ID, dealerBalances.hand + bet * 2, dealerBalances.bank);
  } else {
    // Ход дилера
    while (handValue(dealerHand) < dealerStand) {
      dealerHand.push(drawCard(deck));
    }

    const dealerValue = handValue(dealerHand);
    gameState.dealerStatus = dealerValue > 21 ? 'Перебор!' : 'Стоит';

    if (dealerValue > 21 || playerValue > dealerValue) {
      gameState.gameStatus = 'won';
      gameState.message = '+ Удвоение выиграло! Двойная добыча твоя!';
      
      const multiplier = await getCurrentMultiplier(userId);
      let winnings = bet * (payout - 1) * 2;
      if (multiplier > 1) {
        winnings = Math.floor(winnings * multiplier);
      }
      
      sessionWinnings = winnings;
      await setUserBalances(userId, userBalances.hand + winnings, userBalances.bank);
      userBalances.hand += winnings;
      await setUserBalances(DEALER_ID, Math.max(0, dealerBalances.hand - winnings), dealerBalances.bank);
    } else if (playerValue === dealerValue) {
      gameState.gameStatus = 'push';
      gameState.message = '= Ничья при удвоении! Двойная ставка возвращена.';
      sessionWinnings = 0;
    } else {
      gameState.gameStatus = 'lost';
      gameState.message = '- Удвоение проиграло! Теряешь двойную ставку.';
      sessionWinnings = -bet * 2;
      
      await setUserBalances(userId, userBalances.hand - bet * 2, userBalances.bank);
      userBalances.hand -= bet * 2;
      await setUserBalances(DEALER_ID, dealerBalances.hand + bet * 2, dealerBalances.bank);
    }
  }

  const embed = createGameEmbed(
    playerHand, 
    dealerHand, 
    gameState, 
    interaction.user.displayName, 
    bet * 2, // Показываем удвоенную ставку
    userBalances, 
    false,
    sessionWinnings,
    moneda,
    dealerBalances.hand
  );

  await safeInteractionUpdate(interaction, { embeds: [embed], components: [] });
  collector.stop();
}

async function handleSplit(interaction, deck, playerHand, dealerHand, bet, userBalances, config, collector, moneda) {
  const userId = interaction.user.id;
  const payout = config.payout || 2;
  const dealerStand = config.dealerStand || 17;

  // Проверка возможности разделения
  if (playerHand.length !== 2 || 
      playerHand[0].name !== playerHand[1].name || 
      userBalances.hand < bet * 2) {
    await interaction.reply({
      content: '❌ Нельзя разделить. Нужны две одинаковые карты и достаточный баланс.',
      flags: MessageFlags.Ephemeral
    });
    return;
  }

  // Создаём две руки
  const hand1 = [playerHand[0], drawCard(deck)];
  const hand2 = [playerHand[1], drawCard(deck)];

  // Играем обе руки автоматически (упрощённая версия)
  const hands = [hand1, hand2];
  const results = [];

  for (let i = 0; i < hands.length; i++) {
    let hand = hands[i];
    let value = handValue(hand);
    
    // Простая стратегия: берём карты, пока меньше 17
    while (value < 17 && value <= 21) {
      hand.push(drawCard(deck));
      value = handValue(hand);
    }
    
    results.push(value);
  }

  // Ход дилера
  while (handValue(dealerHand) < dealerStand) {
    dealerHand.push(drawCard(deck));
  }

  const dealerValue = handValue(dealerHand);
  let totalResult = 0;
  let resultMessage = '**РЕЗУЛЬТАТ РАЗДЕЛЕНИЯ:**\n';

  const multiplier = await getCurrentMultiplier(userId);

  for (let i = 0; i < 2; i++) {
    const handVal = results[i];
    resultMessage += `Рука ${i + 1}: ${handToString(hands[i])} (${handVal}) - `;
    
    if (handVal > 21) {
      resultMessage += 'Перебор! Ставка проиграна.\n';
      totalResult -= bet;
    } else if (dealerValue > 21 || handVal > dealerValue) {
      let winnings = bet * (payout - 1);
      if (multiplier > 1) {
        winnings = Math.floor(winnings * multiplier);
      }
      resultMessage += `Победа! Выигрыш ${winnings.toLocaleString('ru-RU')} ${moneda}.\n`;
      totalResult += winnings;
    } else if (handVal === dealerValue) {
      resultMessage += 'Ничья! Ставка возвращена.\n';
    } else {
      resultMessage += 'Проигрыш!\n';
      totalResult -= bet;
    }
  }

  await setUserBalances(userId, userBalances.hand + totalResult, userBalances.bank);
  userBalances.hand += totalResult;
  const dealerBalances = await getDealerBalances(config);
  await setUserBalances(DEALER_ID, Math.max(0, dealerBalances.hand - totalResult), dealerBalances.bank);
  
  // Лог результата разделения
  await logGamblingCommand(interaction.user, 'blackjack', {
    amount: `${bet} ${moneda}`,
    result: `SPLIT ${totalResult > 0 ? 'WON' : totalResult < 0 ? 'LOST' : 'PUSH'} - Net: ${totalResult}`,
    additional: `Split hands completed`
  });

  let gameState = {
    gameActive: false,
    gameStatus: totalResult > 0 ? 'won' : (totalResult < 0 ? 'lost' : 'push'),
    playerStatus: 'Разделение завершено',
    dealerStatus: dealerValue > 21 ? 'Перебор!' : 'Стоит',
    message: resultMessage
  };

  const embed = createGameEmbed(
    hands[0], // Показываем первую руку
    dealerHand, 
    gameState, 
    interaction.user.displayName, 
    bet * 2, // Общая сумма ставки
    userBalances, 
    false,
    totalResult,
    moneda,
    dealerBalances.hand
  );

  await safeInteractionUpdate(interaction, { embeds: [embed], components: [] });
  collector.stop();
}

async function handleSurrender(interaction, playerHand, dealerHand, bet, userBalances, collector, moneda) {
  const userId = interaction.user.id;
  
  // Сдача — теряешь половину ставки
  const loss = Math.floor(bet / 2);
  
  await setUserBalances(userId, userBalances.hand - loss, userBalances.bank);
  userBalances.hand -= loss;
  const dealerBalances = await getDealerBalances(config);
  await setUserBalances(DEALER_ID, dealerBalances.hand + loss, dealerBalances.bank);

  let gameState = {
    gameActive: false,
    gameStatus: 'lost',
    playerStatus: 'Сдался',
    dealerStatus: 'Победа',
    message: `- Ты сдался! Теряешь половину ставки (${loss.toLocaleString('ru-RU')} ${moneda}).`
  };

  const embed = createGameEmbed(
    playerHand, 
    dealerHand, 
    gameState, 
    interaction.user.displayName, 
    bet, 
    userBalances, 
    false,
    -loss,
    moneda,
    dealerBalances.hand
  );

  await safeInteractionUpdate(interaction, { embeds: [embed], components: [] });
  collector.stop();
}

// ═══════════════════════════════════════════════════════════════
// 🕸️ ПАУТИННАЯ ДУЭЛЬ (PVP)
// ═══════════════════════════════════════════════════════════════

async function startPvPBlackjack(interaction, challenger, opponent, bet, config) {
  const moneda = config?.casino?.moneda || '🪙';
  
  try {
    // Списываем ставку с обоих игроков
    const challengerBalances = await getUserBalances(challenger.id);
    const opponentBalances = await getUserBalances(opponent.id);
    
    await setUserBalances(challenger.id, challengerBalances.hand - bet, challengerBalances.bank);
    await setUserBalances(opponent.id, opponentBalances.hand - bet, opponentBalances.bank);
    
    // Создаём колоды для обоих игроков
    const challengerDeck = createDeck();
    const opponentDeck = createDeck();
    
    // Раздаём начальные карты
    const challengerHand = [drawCard(challengerDeck), drawCard(challengerDeck)];
    const opponentHand = [drawCard(opponentDeck), drawCard(opponentDeck)];
    
    // Состояние игры
    const gameState = {
      challenger: {
        hand: challengerHand,
        deck: challengerDeck,
        finished: false,
        busted: false,
        blackjack: handValue(challengerHand) === 21
      },
      opponent: {
        hand: opponentHand,
        deck: opponentDeck,
        finished: false,
        busted: false,
        blackjack: handValue(opponentHand) === 21
      },
      currentPlayer: challenger.id,
      bet: bet
    };
    
    // Проверка начальных блэкджеков
    if (gameState.challenger.blackjack && gameState.opponent.blackjack) {
      return await endPvPGame(interaction, challenger, opponent, gameState, 'tie', config);
    } else if (gameState.challenger.blackjack) {
      return await endPvPGame(interaction, challenger, opponent, gameState, 'challenger', config);
    } else if (gameState.opponent.blackjack) {
      return await endPvPGame(interaction, challenger, opponent, gameState, 'opponent', config);
    }
    
    // Начальное сообщение загрузки
    const loadingEmbed = new EmbedBuilder()
      .setTitle('🕸️ ПАУТИННАЯ ДУЭЛЬ НАЧИНАЕТСЯ')
      .setDescription('Натягиваем нити...')
      .setColor(0xf39c12);
    
    await interaction.editReply({
      embeds: [loadingEmbed],
      components: []
    });
    
    // Начинаем игру через мгновение
    setTimeout(async () => {
      await displayPvPGame(interaction, challenger, opponent, gameState, config);
    }, 1000);
    
  } catch (error) {
    console.error('Error in PvP Blackjack:', error);
    await interaction.followUp({
      content: '❌ Паутина порвалась при запуске дуэли. Ставки возвращены.',
      flags: MessageFlags.Ephemeral
    });
  }
}

async function displayPvPGame(interaction, challenger, opponent, gameState, config) {
  const moneda = config?.casino?.moneda || '🪙';
  const currentPlayer = gameState.currentPlayer === challenger.id ? challenger : opponent;
  const currentPlayerState = gameState.currentPlayer === challenger.id ? gameState.challenger : gameState.opponent;
  
  const embed = new EmbedBuilder()
    .setTitle('🕸️ ДУЭЛЬ В ПАУТИНЕ')
    .setColor(gameState.currentPlayer === challenger.id ? 0x3498db : 0xe74c3c)
    .setDescription(`**Ход: ${currentPlayer.displayName}**\n\n🩸 **Котёл:** ${(gameState.bet * 2).toLocaleString('ru-RU')} ${moneda}`)
    .addFields(
      {
        name: `🎯 ${challenger.displayName} (${handValue(gameState.challenger.hand)})`,
        value: `${handToString(gameState.challenger.hand)}${gameState.challenger.finished ? ' ✅' : ''}${gameState.challenger.busted ? ' 💥' : ''}`,
        inline: false
      },
      {
        name: `🎯 ${opponent.displayName} (${handValue(gameState.opponent.hand)})`,
        value: `${handToString(gameState.opponent.hand)}${gameState.opponent.finished ? ' ✅' : ''}${gameState.opponent.busted ? ' 💥' : ''}`,
        inline: false
      }
    )
    .setFooter({ text: `Нить у: ${currentPlayer.displayName}` })
    .setTimestamp();
  
  // Кнопки для текущего игрока
  const buttons = new ActionRowBuilder();
  
  if (!currentPlayerState.finished && !currentPlayerState.busted) {
    buttons.addComponents(
      new ButtonBuilder()
        .setCustomId(`pvp_hit_${gameState.currentPlayer}`)
        .setLabel('Ещё 🃏')
        .setStyle(ButtonStyle.Primary),
      new ButtonBuilder()
        .setCustomId(`pvp_stand_${gameState.currentPlayer}`)
        .setLabel('Хватит ✋')
        .setStyle(ButtonStyle.Secondary)
    );
  }
  
  await interaction.editReply({
    content: `${currentPlayer}`,
    embeds: [embed],
    components: buttons.components.length > 0 ? [buttons] : []
  });
  
  // Сборщик действий игрока
  const filter = i => i.user.id === gameState.currentPlayer && i.customId.startsWith('pvp_');
  const collector = interaction.channel.createMessageComponentCollector({ filter, time: 45000 });
  
  collector.on('collect', async i => {
    const action = i.customId.split('_')[1];
    const playerId = i.customId.split('_')[2];
    const playerState = playerId === challenger.id ? gameState.challenger : gameState.opponent;
    
    if (action === 'hit') {
      // Игрок берёт карту
      const newCard = drawCard(playerState.deck);
      playerState.hand.push(newCard);
      
      const handVal = handValue(playerState.hand);
      if (handVal > 21) {
        playerState.busted = true;
        playerState.finished = true;
      }
      
      await i.deferUpdate();
      
      // Проверяем, закончил ли текущий игрок
      if (playerState.busted || playerState.finished) {
        await switchTurnOrEnd(interaction, challenger, opponent, gameState, config);
      } else {
        await displayPvPGame(interaction, challenger, opponent, gameState, config);
      }
      
    } else if (action === 'stand') {
      // Игрок останавливается
      playerState.finished = true;
      await i.deferUpdate();
      await switchTurnOrEnd(interaction, challenger, opponent, gameState, config);
    }
    
    collector.stop();
  });
  
  collector.on('end', (_, reason) => {
    if (reason === 'time') {
      // Автоматическая остановка по таймауту
      const playerState = gameState.currentPlayer === challenger.id ? gameState.challenger : gameState.opponent;
      playerState.finished = true;
      switchTurnOrEnd(interaction, challenger, opponent, gameState, config);
    }
  });
}

async function switchTurnOrEnd(interaction, challenger, opponent, gameState, config) {
  // Проверяем, закончили ли оба игрока
  if (gameState.challenger.finished && gameState.opponent.finished) {
    return await determinePvPWinner(interaction, challenger, opponent, gameState, config);
  }
  
  // Передаём ход
  if (gameState.currentPlayer === challenger.id && !gameState.opponent.finished) {
    gameState.currentPlayer = opponent.id;
    await displayPvPGame(interaction, challenger, opponent, gameState, config);
  } else if (gameState.currentPlayer === opponent.id && !gameState.challenger.finished) {
    gameState.currentPlayer = challenger.id;
    await displayPvPGame(interaction, challenger, opponent, gameState, config);
  } else {
    await determinePvPWinner(interaction, challenger, opponent, gameState, config);
  }
}

async function determinePvPWinner(interaction, challenger, opponent, gameState, config) {
  const challengerValue = handValue(gameState.challenger.hand);
  const opponentValue = handValue(gameState.opponent.hand);
  
  let winner = null;
  
  // Определяем победителя
  if (gameState.challenger.busted && gameState.opponent.busted) {
    winner = 'tie'; // Перебор у обоих
  } else if (gameState.challenger.busted) {
    winner = 'opponent';
  } else if (gameState.opponent.busted) {
    winner = 'challenger';
  } else if (challengerValue > opponentValue) {
    winner = 'challenger';
  } else if (opponentValue > challengerValue) {
    winner = 'opponent';
  } else {
    winner = 'tie';
  }
  
  await endPvPGame(interaction, challenger, opponent, gameState, winner, config);
}

async function endPvPGame(interaction, challenger, opponent, gameState, winner, config) {
  const moneda = config?.casino?.moneda || '🪙';
  const pot = gameState.bet * 2;
  
  // Считаем выплаты
  let challengerPayout = 0;
  let opponentPayout = 0;
  let resultText = '';
  let embedColor = 0x95a5a6; // Серый для ничьей
  
  if (winner === 'challenger') {
    challengerPayout = pot;
    opponentPayout = 0;
    resultText = `🏆 **${challenger.displayName} ОПУТАЛ СОПЕРНИКА!**`;
    embedColor = 0x2ecc71;
  } else if (winner === 'opponent') {
    challengerPayout = 0;
    opponentPayout = pot;
    resultText = `🏆 **${opponent.displayName} ОПУТАЛ СОПЕРНИКА!**`;
    embedColor = 0x2ecc71;
  } else {
    // Ничья — возвращаем ставки
    challengerPayout = gameState.bet;
    opponentPayout = gameState.bet;
    resultText = `🤝 **НИЧЬЯ!**`;
    embedColor = 0xf39c12;
  }
  
  // Обновляем балансы
  if (challengerPayout > 0) {
    const challengerBalances = await getUserBalances(challenger.id);
    await setUserBalances(challenger.id, challengerBalances.hand + challengerPayout, challengerBalances.bank);
  }
  
  if (opponentPayout > 0) {
    const opponentBalances = await getUserBalances(opponent.id);
    await setUserBalances(opponent.id, opponentBalances.hand + opponentPayout, opponentBalances.bank);
  }
  
  // Финальный embed
  const finalEmbed = new EmbedBuilder()
    .setTitle('🕸️ ИТОГИ ПАУТИННОЙ ДУЭЛИ')
    .setColor(embedColor)
    .setDescription(resultText)
    .addFields(
      {
        name: `🎯 ${challenger.displayName} (${handValue(gameState.challenger.hand)})`,
        value: `${handToString(gameState.challenger.hand)}\n🩸 **Выплата:** ${challengerPayout.toLocaleString('ru-RU')} ${moneda}`,
        inline: true
      },
      {
        name: `🎯 ${opponent.displayName} (${handValue(gameState.opponent.hand)})`,
        value: `${handToString(gameState.opponent.hand)}\n🩸 **Выплата:** ${opponentPayout.toLocaleString('ru-RU')} ${moneda}`,
        inline: true
      },
      {
        name: '🩸 Общий котёл',
        value: `${pot.toLocaleString('ru-RU')} ${moneda}`,
        inline: false
      }
    )
    .setFooter({ text: 'Паутина запомнила эту схватку 🕸️' })
    .setTimestamp();
  
  await interaction.editReply({
    content: `${challenger} ${opponent}`,
    embeds: [finalEmbed],
    components: []
  });
  
  // Лог PvP-игры
  await logGamblingCommand(challenger, 'blackjack-pvp', {
    amount: `${gameState.bet} ${moneda}`,
    result: winner === 'challenger' ? 'WIN' : winner === 'tie' ? 'TIE' : 'LOSS',
    additional: `PvP vs ${opponent.displayName} - Payout: ${challengerPayout}`
  });
  
  await logGamblingCommand(opponent, 'blackjack-pvp', {
    amount: `${gameState.bet} ${moneda}`,
    result: winner === 'opponent' ? 'WIN' : winner === 'tie' ? 'TIE' : 'LOSS',
    additional: `PvP vs ${challenger.displayName} - Payout: ${opponentPayout}`
  });
}

