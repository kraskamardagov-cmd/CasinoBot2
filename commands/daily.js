// ═══════════════════════════════════════════════════════════════
// 🕷️ ЕЖЕДНЕВНАЯ ДОБЫЧА ЛОГОВА (spider edition)
// ═══════════════════════════════════════════════════════════════

import { SlashCommandBuilder, EmbedBuilder, MessageFlags, AttachmentBuilder } from 'discord.js';
import { addUserIfNotExists, updateUserBalance, getUserBalance } from '../db.js';
import { checkJailStatus } from '../util/jailSystem.js';
import { logGamblingCommand } from '../util/selectiveLogging.js';
import yaml from 'js-yaml';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const config = yaml.load(fs.readFileSync('./config.yml', 'utf8'));

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const SPIDER_COLOR = 0x8b5cf6;

// Ищем паучью картинку в assets (png или jpg — какая найдётся)
function findSpiderImage() {
  const candidates = [
    path.join(__dirname, 'assets', 'daily_spider.png'),
    path.join(__dirname, 'assets', 'daily_spider.jpg'),
    path.join(process.cwd(), 'assets', 'daily_spider.png'),
    path.join(process.cwd(), 'assets', 'daily_spider.jpg'),
    path.join(process.cwd(), 'daily_spider.png'),
    path.join(process.cwd(), 'daily_spider.jpg'),
  ];
  return candidates.find(p => fs.existsSync(p)) || null;
}

export const data = new SlashCommandBuilder()
  .setName('daily')
  .setDescription('🕸️ Забрать ежедневную добычу в Логове');

export async function execute(interaction) {
  const userId = interaction.user.id;
  const moneda = config?.casino?.moneda || '💰';

  // Проверяем, не в коконе ли игрок (тюрьма)
  if (!(await checkJailStatus(userId, interaction, config))) {
    return;
  }

  await addUserIfNotExists(userId);

  // Проверяем, включены ли ежедневные награды
  if (!config.rewards.daily.enabled) {
    const disabledEmbed = new EmbedBuilder()
      .setTitle('🕸️ Добыча закрыта коконом')
      .setColor(0xff0000)
      .setDescription('**Ежедневная добыча временно недоступна**\n\n🕷️ *Хозяин Логова может открыть её в настройках*')
      .setFooter({ text: 'Паучий Казик • Система добычи' })
      .setTimestamp();

    return interaction.reply({ embeds: [disabledEmbed], flags: MessageFlags.Ephemeral });
  }

  try {
    // Получаем данные игрока из базы
    const userData = await getUserRewardData(userId);
    const now = new Date();
    const lastDaily = userData.last_daily ? new Date(userData.last_daily) : null;

    // Проверяем перерыв
    if (lastDaily) {
      const cooldownMs = config.rewards.daily.cooldownHours * 60 * 60 * 1000;
      const timeSinceLastDaily = now.getTime() - lastDaily.getTime();

      if (timeSinceLastDaily < cooldownMs) {
        const remainingTime = cooldownMs - timeSinceLastDaily;
        const hoursRemaining = Math.floor(remainingTime / (1000 * 60 * 60));
        const minutesRemaining = Math.floor((remainingTime % (1000 * 60 * 60)) / (1000 * 60));

        const cooldownEmbed = new EmbedBuilder()
          .setTitle('🕸️ Паутина ещё не сплелась')
          .setColor(SPIDER_COLOR)
          .setDescription('**Ты уже забрал сегодняшнюю добычу**\n\n🕷️ *Паук плетёт новую — возвращайся позже*')
          .addFields([
            {
              name: '⌛ До следующей добычи',
              value: `\`\`\`🕸️ ${hoursRemaining} ч ${minutesRemaining} мин\n🥚 Кокон зреет\n💰 Запасайся терпением!\`\`\``,
              inline: false
            }
          ])
          .setThumbnail(interaction.user.displayAvatarURL())
          .setFooter({
            text: `Паучий Казик • Следующая добыча: ${new Date(lastDaily.getTime() + cooldownMs).toLocaleTimeString('ru-RU')}`,
            iconURL: interaction.client.user.displayAvatarURL()
          })
          .setTimestamp();

        return interaction.reply({ embeds: [cooldownEmbed], flags: MessageFlags.Ephemeral });
      }
    }

    // Считаем награду с «приятными» числами
    const minAmount = config.rewards.daily.minAmount;
    const maxAmount = config.rewards.daily.maxAmount;

    let baseReward = Math.floor(Math.random() * (maxAmount - minAmount + 1)) + minAmount;

    const variation = Math.floor(Math.random() * 200) - 100;
    baseReward = Math.max(minAmount, Math.min(maxAmount, baseReward + variation));

    const roundingOptions = [1, 3, 7, 11, 13, 17, 19, 23, 27, 31, 37, 41, 43, 47];
    const roundingFactor = roundingOptions[Math.floor(Math.random() * roundingOptions.length)];
    baseReward = Math.floor(baseReward / 10) * 10 + roundingFactor;

    baseReward = Math.max(minAmount, Math.min(maxAmount, baseReward));
    const finalReward = baseReward;

    // Считаем серию
    let streak = userData.daily_streak || 0;
    if (lastDaily) {
      const daysSinceLastDaily = Math.floor((now - lastDaily) / (1000 * 60 * 60 * 24));
      if (daysSinceLastDaily === 1) {
        streak += 1;
      } else if (daysSinceLastDaily > 1) {
        streak = 1;
      }
    } else {
      streak = 1;
    }

    // Обновляем базу
    await updateUserBalance(userId, finalReward);
    await updateRewardData(userId, 'daily', now, streak);

    // Логируем добычу
    await logGamblingCommand(interaction.user, 'daily', {
      amount: `${finalReward} ${moneda}`,
      result: `CLAIMED - Day ${streak} streak`,
      additional: 'Daily reward collected'
    });

    // Получаем обновлённый баланс
    const newBalance = await getUserBalance(userId);

    const rewardEmbed = new EmbedBuilder()
      .setTitle('🕸️ Добыча в коконе — забирай!')
      .setColor(SPIDER_COLOR)
      .setDescription(`**Логово щедро, ${interaction.user.username}!**\n\n🕷️ *Паук оставил тебе свою долю*`)
      .setThumbnail(interaction.user.displayAvatarURL())
      .addFields([
        {
          name: '🥚 Добыча из кокона',
          value: `\`\`\`💰 ${finalReward.toLocaleString()} монет\n🎯 Зачислено в лапы\n🕸️ Трать с умом!\`\`\``,
          inline: true
        },
        {
          name: '🕸️ Запасы в паутине',
          value: `\`\`\`💳 ${newBalance.toLocaleString()} монет\n📈 Всего средств\n🏦 Готов к играм\`\`\``,
          inline: true
        },
        {
          name: '🕸️ Паучья верность',
          value: `\`\`\`🎯 ${streak} дн. подряд\n⭐ Не рви нить серии!\n🎁 Больше дней = больше добычи\`\`\``,
          inline: false
        }
      ]);

    // Информация о следующей добыче
    if (config.rewards.display.showNextAvailable) {
      const nextAvailable = new Date(now.getTime() + (config.rewards.daily.cooldownHours * 60 * 60 * 1000));
      rewardEmbed.addFields([
        {
          name: '⏰ Следующая добыча',
          value: `\`\`\`🕸️ ${nextAvailable.toLocaleString('ru-RU')}\n⌛ Через ${config.rewards.daily.cooldownHours} ч\n🕷️ Не пропусти!\`\`\``,
          inline: false
        }
      ]);
    }

    rewardEmbed.setFooter({
      text: 'Паучий Казик • Возвращайся завтра за новой добычей!',
      iconURL: interaction.client.user.displayAvatarURL()
    });
    rewardEmbed.setTimestamp();

    // Паучья картинка — только локальный файл, никаких дохлых ссылок
    const imagePath = findSpiderImage();
    let replyOptions;
    if (imagePath) {
      const attachment = new AttachmentBuilder(imagePath, { name: path.basename(imagePath) });
      rewardEmbed.setImage(`attachment://${path.basename(imagePath)}`);
      replyOptions = { embeds: [rewardEmbed], files: [attachment] };
    } else {
      console.log('[daily] Паучья картинка не найдена — отправляю эмбед без неё');
      replyOptions = { embeds: [rewardEmbed] };
    }

    await interaction.reply(replyOptions);

  } catch (error) {
    console.error('=== ОШИБКА В КОМАНДЕ daily ===');
    console.error(error);
    const errorEmbed = new EmbedBuilder()
      .setTitle('🕷️ Паутина дрогнула')
      .setColor(0xff0000)
      .setDescription('**Что-то порвалось в паутине Логова**\n\n🕸️ *Попробуй ещё раз через пару минут*')
      .setFooter({ text: 'Паучий Казик • Система добычи' });

    await interaction.reply({ embeds: [errorEmbed], flags: MessageFlags.Ephemeral });
  }
}

// ═══════════════════════════════════════════════════════════════
// 🛠️ ВСПОМОГАТЕЛЬНЫЕ ФУНКЦИИ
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
