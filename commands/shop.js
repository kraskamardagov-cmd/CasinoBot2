// ====== ЛОГОВО ПАУКА | МАГАЗИН РОЛЕЙ ======
import {
  SlashCommandBuilder,
  EmbedBuilder,
  ActionRowBuilder,
  StringSelectMenuBuilder,
} from 'discord.js';
import mysql from 'mysql2/promise';

// ===== НАСТРОЙКИ: проверь и заполни под свой бот =====
const DB = {
  host: 'localhost',
  user: 'root',
  password: 'zander228',
  database: 'casino_bot',
};

const USER_TABLE = 'users';
const COL_ID = 'user_id';

// Создай роли на сервере и вставь сюда их ID
const ROLES = [
  { roleId: '1583555094824362196', name: '🌙 Лунная Пряжа',      price: 50000 },
  { roleId: '1583555205314912347', name: '🥇 Золотая Нить',       price: 75000 },
  { roleId: '1583555305416032437', name: '💎 Жемчужная Паутина',  price: 100000 },
  { roleId: '1583555364761243748', name: '🩸 Алый Шёлк',          price: 150000 },
  { roleId: '1583555421023637616', name: '🖤 Багровый Бархат',    price: 200000 },
  { roleId: '1583555469962641579', name: '🕷️ Повелитель Пауков', price: 250000 },
];

const fmt = n => n.toLocaleString('ru-RU');

export default {
  data: new SlashCommandBuilder()
    .setName('shop')
    .setDescription('Магазин ролей Логова паука'),

  async execute(interaction) {
    const embed = new EmbedBuilder()
      .setColor(0x1a1a2e)
      .setTitle('🕸️ Логово паука | Магазин')
      .setDescription(
        'Сеть раскинута, vessiere. Выбирай роль.\n\n' +
        ROLES.map(r => `${r.name} — ${fmt(r.price)} 💰`).join('\n') +
        '\n\nКупленная роль выдаётся на сервере автоматически.'
      );

    const menu = new StringSelectMenuBuilder()
      .setCustomId('shop_role')
      .setPlaceholder('Выбери роль для покупки')
      .addOptions(
        ROLES.map(r => ({
          label: r.name,
          description: `Цена: ${fmt(r.price)} 💰`,
          value: r.roleId,
        }))
      );

    await interaction.reply({
      embeds: [embed],
      components: [new ActionRowBuilder().addComponents(menu)],
    });

    const collector = interaction.channel.createMessageComponentCollector({
      filter: i => i.customId === 'shop_role',
      time: 5 * 60 * 1000,
    });

    collector.on('collect', async i => {
      try {
        const roleId = i.values[0];
        const config = ROLES.find(r => r.roleId === roleId);
        const role = i.guild.roles.cache.get(roleId);

        if (!role) {
          return i.reply({
            content: '🕸️ Этой роли пока нет на сервере. Владелец должен её создать.',
            ephemeral: true,
          });
        }

        const member = await i.guild.members.fetch(i.user.id);
        if (member.roles.cache.has(roleId)) {
          return i.reply({
            content: `Ты уже владеешь «${config.name}», vessiere. Нить уже сплетена.`,
            ephemeral: true,
          });
        }

        const conn = await mysql.createConnection(DB);
        try {
          const [rows] = await conn.query(
            `SELECT hand, bank FROM ?? WHERE ?? = ? FOR UPDATE`,
            [USER_TABLE, COL_ID, i.user.id]
          );

          if (!rows.length) {
            return i.reply({
              content: '🕸️ Тебя ещё нет в сети, vessiere. Сначала используй любую команду бота, чтобы войти в учёт.',
              ephemeral: true,
            });
          }

          const hand = Number(rows[0].hand) || 0;
          const bank = Number(rows[0].bank) || 0;
          const total = hand + bank;
          const price = config.price;

          if (total < price) {
            return i.reply({
              content: `🕸️ Добычи не хватает: нужно ${fmt(price)} 💰, у тебя ${fmt(total)} 💰. Охоться дальше.`,
              ephemeral: true,
            });
          }

          // Списываем сначала с рук, остаток — из банка
          const fromHand = Math.min(hand, price);
          const fromBank = price - fromHand;

          const [result] = await conn.query(
            `UPDATE ?? SET hand = hand - ?, bank = bank - ? WHERE ?? = ? AND hand >= ? AND bank >= ?`,
            [USER_TABLE, fromHand, fromBank, COL_ID, i.user.id, fromHand, fromBank]
          );

          if (result.affectedRows === 0) {
            return i.reply({
              content: '🕸️ Не удалось списать добычу. Попробуй ещё раз.',
              ephemeral: true,
            });
          }

          await member.roles.add(roleId);

          return i.reply({
            content: `🩸 «${config.name}» теперь твоя. Нить вплетена в твою сеть.`,
            ephemeral: true,
          });
        } finally {
          await conn.end();
        }
      } catch (err) {
        console.error('Ошибка покупки роли:', err);
        if (!i.replied) {
          await i.reply({
            content: '🕸️ Сеть запуталась, покупка сорвалась. Попробуй позже.',
            ephemeral: true,
          }).catch(() => {});
        }
      }
    });
  },
};
