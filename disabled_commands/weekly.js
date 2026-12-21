// ═══════════════════════════════════════════════════════════════
// 📅 КОМАНДА ЕЖЕНЕДЕЛЬНЫХ НАГРАД
// ═══════════════════════════════════════════════════════════════

import {  SlashCommandBuilder, EmbedBuilder , MessageFlags } from 'discord.js';
import { addUserIfNotExists, updateUserBalance, getUserBalance } from '../db.js';
import { logGamblingCommand } from '../util/selectiveLogging.js';
import yaml from 'js-yaml';
import fs from 'fs';

const config = yaml.load(fs.readFileSync('./config.yml', 'utf8'));

export const data = new SlashCommandBuilder()
  .setName('weekly')
  .setDescription('🎁 Забрать недельную награду казино');

export async function execute(interaction) {
  const userId = interaction.user.id;
  const moneda = config?.casino?.moneda || '💰';
  await addUserIfNotExists(userId);

  // Проверяем, включены ли недельные награды
  if (!config.rewards.weekly.enabled) {
    const disabledEmbed = new EmbedBuilder()
      .setTitle('❌ Недельные награды отключены')
      .setColor(0xff0000)
      .setDescription('**Недельные награды временно отключены**\n\n🔧 *Администратор может включить их в конфигурации*')
      .setFooter({ text: 'Casino Bot • Система наград' })
      .setTimestamp();

    return interaction.reply({ embeds: [disabledEmbed], flags: MessageFlags.Ephemeral });
  }

  try {
    // Получаем данные игрока из базы
    const userData = await getUserRewardData(userId);
    const now = new Date();
    const lastWeekly = userData.last_weekly ? new Date(userData.last_weekly) : null;
    
    // Проверяем перерыв
    if (lastWeekly) {
      const cooldownMs = config.rewards.weekly.cooldownHours * 60 * 60 * 1000;
      const timeSinceLastWeekly = now.getTime() - lastWeekly.getTime();
      
      if (timeSinceLastWeekly < cooldownMs) {
        const remainingTime = cooldownMs - timeSinceLastWeekly;
        const daysRemaining = Math.floor(remainingTime / (1000 * 60 * 60 * 24));
        const hoursRemaining = Math.floor((remainingTime % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
        
        const cooldownEmbed = new EmbedBuilder()
          .setTitle('⏰ Недельная награда ещё недоступна')
          .setColor(0xffa500)
          .setDescription('**Ты уже забрал недельную награду**\n\n🕐 *Возвращайся на следующей неделе за следующей*')
          .addFields([
            {
              name: '⌛ Осталось ждать',
              value: `\`\`\`🗓️ ${daysRemaining} дн. ${hoursRemaining} ч\n🎁 Следующая недельная награда\n💰 Она того стоит!\`\`\``,
              inline: false
            }
          ])
          .setThumbnail(interaction.user.displayAvatarURL())
          .setFooter({ 
            text: `Casino Bot • Следующая награда: ${new Date(lastWeekly.getTime() + cooldownMs).toLocaleDateString('ru-RU')}`,
            iconURL: interaction.client.user.displayAvatarURL()
          })
          .setTimestamp();

        return interaction.reply({ embeds: [cooldownEmbed], flags: MessageFlags.Ephemeral });
      }
    }

    // Считаем награду с естественными числами
    const minAmount = config.rewards.weekly.minAmount;
    const maxAmount = config.rewards.weekly.maxAmount;
    
    // Случайная база
    let baseReward = Math.floor(Math.random() * (maxAmount - minAmount + 1)) + minAmount;
    
    // Широкая вариация для недельных наград
    const variation = Math.floor(Math.random() * 1000) - 500; // от -500 до +500
    baseReward = Math.max(minAmount, Math.min(maxAmount, baseReward + variation));
    
    // Для недельных наград числа разнообразнее
    const roundingOptions = [
      7, 13, 17, 23, 29, 31, 37, 41, 43, 47, 53, 59, 61, 67, 71, 73, 79, 83, 89, 97,
      101, 107, 113, 127, 131, 137, 139, 149, 151, 157, 163, 167, 173, 179, 181, 191, 193, 197
    ];
    const roundingFactor = roundingOptions[Math.floor(Math.random() * roundingOptions.length)];
    baseReward = Math.floor(baseReward / 100) * 100 + roundingFactor;
    
    // Гарантируем попадание в допустимый диапазон
    baseReward = Math.max(minAmount, Math.min(maxAmount, baseReward));
    const finalReward = baseReward; // без множителей
    
    // Считаем серию
    let streak = userData.weekly_streak || 0;
    if (lastWeekly) {
      const weeksSinceLastWeekly = Math.floor((now - lastWeekly) / (1000 * 60 * 60 * 24 * 7));
      if (weeksSinceLastWeekly === 1) {
        streak += 1; // продолжаем серию
      } else if (weeksSinceLastWeekly > 1) {
        streak = 1; // сбрасываем серию
      }
    } else {
      streak = 1; // первый раз
    }

    // Бонус за серию недель (награда за постоянство)
    let streakBonus = 0;
    if (streak >= 4) { // 1 месяц подряд
      streakBonus = Math.floor(finalReward * 0.1); // +10%
    }
    if (streak >= 12) { // 3 месяца подряд
      streakBonus = Math.floor(finalReward * 0.2); // +20%
    }

    const totalReward = finalReward + streakBonus;

    // Обновляем базу
    await updateUserBalance(userId, totalReward);
    await updateRewardData(userId, 'weekly', now, streak);
    
    // Логируем недельную награду
    await logGamblingCommand(interaction.user, 'weekly', {
      amount: `${totalReward} ${moneda}`,
      result: `CLAIMED - Week ${streak} streak`,
      additional: `Base: ${finalReward} | Streak bonus: ${streakBonus}`
    });
    
    // Получаем обновлённый баланс
    const newBalance = await getUserBalance(userId);

    // Embed с наградой
    const rewardEmbed = new EmbedBuilder()
      .setTitle('🎊 Недельная награда получена!')
      .setColor(config.rewards.display.embedColor || 0x00ff00)
      .setDescription(`**Прекрасно, ${interaction.user.username}!**\n\n💎 *Ты получил свою большую недельную награду*`)
      .setThumbnail(interaction.user.displayAvatarURL())
      .addFields([
        {
          name: '💰 Недельная награда',
          value: `\`\`\`💵 ${finalReward.toLocaleString()} монет${streakBonus > 0 ? `\n🔥 +${streakBonus.toLocaleString()} бонус за серию` : ''}\n💎 Серьёзная сумма!\`\`\``,
          inline: true
        },
        {
          name: '👛 Обновлённый баланс',
          value: `\`\`\`💳 ${newBalance.toLocaleString()} монет\n📈 Всего средств\n🏦 Готов к крупным ставкам!\`\`\``,
          inline: true
        },
        {
          name: '📅 Недельная серия',
          value: `\`\`\`🎯 ${streak} нед. подряд\n⭐ Постоянство вознаграждается!\n🏆 Больше недель = больше бонусов\`\`\``,
          inline: false
        }
      ]);



    if (streakBonus > 0) {
      rewardEmbed.addFields([
        {
          name: '🔥 Бонус за постоянство',
          value: `\`\`\`🏆 ${streakBonus.toLocaleString()} доп. монет\n📅 ${streak} нед. подряд\n⭐ Награда за верность!\`\`\``,
          inline: true
        }
      ]);
    }

    // Информация о следующей награде
    if (config.rewards.display.showNextAvailable) {
      const nextAvailable = new Date(now.getTime() + (config.rewards.weekly.cooldownHours * 60 * 60 * 1000));
      rewardEmbed.addFields([
        {
          name: '⏰ Следующая недельная награда',
          value: `\`\`\`🗓️ ${nextAvailable.toLocaleDateString('ru-RU')}\n⌛ Через 7 дней\n🎁 Будет ещё больше!\`\`\``,
          inline: false
        }
      ]);
    }

    // Особые сообщения для вех серии
    if (streak === 1) {
      rewardEmbed.addFields([
        {
          name: '🎉 Добро пожаловать в недельную систему!',
          value: `\`\`\`🆕 Первая недельная награда\n🎯 Возвращайся каждую неделю\n💰 Награды будут расти\`\`\``,
          inline: false
        }
      ]);
    } else if (streak === 4) {
      rewardEmbed.addFields([
        {
          name: '🏆 Веха достигнута!',
          value: `\`\`\`🗓️ Месяц постоянства\n💎 Постоянный бонус разблокирован\n⭐ Ты преданный игрок!\`\`\``,
          inline: false
        }
      ]);
    } else if (streak === 12) {
      rewardEmbed.addFields([
        {
          name: '👑 Легенда казино!',
          value: `\`\`\`🏆 3 месяца подряд\n💰 Максимальный бонус разблокирован\n🌟 Ты легенда этого казино!\`\`\``,
          inline: false
        }
      ]);
    }

    rewardEmbed.setFooter({ 
      text: 'Casino Bot • Возвращайся на следующей неделе за новыми наградами!', 
      iconURL: interaction.client.user.displayAvatarURL() 
    });
    rewardEmbed.setTimestamp();

    if (config.rewards.display.enableAnimations) {
      rewardEmbed.setImage('https://i.imgur.com/XOX4LvH.gif'); // GIF недельного празднования
    }

    await interaction.reply({ embeds: [rewardEmbed] });

  } catch (error) {
    console.error('Error in weekly command:', error);
    const errorEmbed = new EmbedBuilder()
      .setTitle('❌ Ошибка системы')
      .setColor(0xff0000)
      .setDescription('**Произошла ошибка при получении недельной награды**\n\n🔧 *Пожалуйста, попробуй ещё раз через пару минут*')
      .setFooter({ text: 'Casino Bot • Система наград' });

    await interaction.reply({ embeds: [errorEmbed], flags: MessageFlags.Ephemeral });
  }
}
// ═══════════════════════════════════════════════════════════════
// 🛠️ ВСПОМОГАТЕЛЬНЫЕ ФУНКЦИИ (общие с daily.js)
// ═══════════════════════════════════════════════════════════════

async function getUserRewardData(userId) {
  const { pool } = await import('../db.js');
  
  try {
    const [results] = await pool.query(`
      SELECT last_daily, last_weekly, daily_streak, weekly_streak 
      FROM users 
      WHERE user_id = ?
    `, [userId]);
    
    return results[0] || {};
  } catch (error) {
    console.error('Error getting user reward data:', error);
    throw error;
  }
}

async function updateRewardData(userId, rewardType, timestamp, streak) {
  const { pool } = await import('../db.js');
  
  const columnMap = {
    daily: 'last_daily',
    weekly: 'last_weekly'
  };
  
  const streakColumnMap = {
    daily: 'daily_streak', 
    weekly: 'weekly_streak'
  };
  
  const timeColumn = columnMap[rewardType];
  const streakColumn = streakColumnMap[rewardType];
  
  if (!timeColumn || !streakColumn) {
    throw new Error('Invalid reward type');
  }
  
  try {
    const [results] = await pool.query(`
      UPDATE users 
      SET ${timeColumn} = ?, ${streakColumn} = ?
      WHERE user_id = ?
    `, [timestamp, streak, userId]);
    
    return results;
  } catch (error) {
    console.error('Error updating reward data:', error);
    throw error;
  }
}
