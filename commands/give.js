// ====== ЛОГОВО ПАУКА | ВЫДАЧА ДОБЫЧИ (АДМИН) ======
import {
  SlashCommandBuilder,
  EmbedBuilder,
  PermissionFlagsBits,
} from 'discord.js';
import mysql from 'mysql2/promise';

// ===== НАСТРОЙКИ: те же, что в shop.js =====
const DB = {
  host: 'localhost',
  user: 'root',
  password: 'zander228',
  database: 'casino_bot',
};

const USER_TABLE = 'users';
const COL_ID = 'user_id';

// ID владельца сервера (можно оставить заглушку — проверка по правам сработает и без него)
const OWNER_ID = '1266797857424412824';

const fmt = n => n.toLocaleString('ru-RU');

export default {
  data: new SlashCommandBuilder()
    .setName('give')
    .setDescription('Выдать добычу игроку (только для глав кокона)')
    .addUserOption(o =>
      o.setName('игрок')
        .setDescription('Кому выдать добычу')
        .setRequired(true)
    )
    .addIntegerOption(o =>
      o.setName('сумма')
        .setDescription('Сколько монет выдать')
        .setRequired(true)
        .setMinValue(1)
    )
    .addStringOption(o =>
      o.setName('куда')
        .setDescription('Куда положить добычу')
        .addChoices(
          { name: 'На руки', value: 'hand' },
          { name: 'В банк', value: 'bank' }
        )
    ),

  async execute(interaction) {
    // Проверка: только главы кокона
    const isAdmin = interaction.member.permissions.has(PermissionFlagsBits.Administrator);
    const isOwner = interaction.user.id === OWNER_ID;

    if (!isAdmin && !isOwner) {
      return interaction.reply({
        content: '🕸️ Кокон закрыт для чужих, vessiere. Выдачей добычи распоряжаются только главы.',
        ephemeral: true,
      });
    }

    const target = interaction.options.getUser('игрок');
    const amount = interaction.options.getInteger('сумма');
    const where = interaction.options.getString('куда') || 'hand';

    if (amount < 1) {
      return interaction.reply({
        content: '🕸️ Добыча должна быть больше нуля.',
        ephemeral: true,
      });
    }

    await interaction.deferReply();

    const conn = await mysql.createConnection(DB);
    try {
      // Если игрока ещё нет в учёте — создаём запись
      await conn.query(
        `INSERT INTO ?? (??) VALUES (?) ON DUPLICATE KEY UPDATE ?? = ??`,
        [USER_TABLE, COL_ID, target.id, COL_ID, COL_ID, target.id]
      );

      const column = where === 'bank' ? 'bank' : 'hand';

      const [result] = await conn.query(
        `UPDATE ?? SET ?? = ?? + ? WHERE ?? = ?`,
        [USER_TABLE, column, column, amount, COL_ID, target.id]
      );

      if (result.affectedRows === 0) {
        return interaction.editReply({
          content: '🕸️ Не удалось выдать добычу. Попробуй ещё раз.',
        });
      }

      const embed = new EmbedBuilder()
        .setColor(0x1a1a2e)
        .setTitle('🕸️ Логово паука | Выдача добычи')
        .setDescription(
          `**${interaction.user}** выдал(а) **${fmt(amount)} 💰** игроку ${target}.\n` +
          `Место: ${where === 'bank' ? '🏦 банк' : '✋ на руки'}.`
        )
        .setTimestamp();

      return interaction.editReply({ embeds: [embed] });
    } catch (err) {
      console.error('Ошибка выдачи добычи:', err);
      return interaction.editReply({
        content: '🕸️ Сеть запуталась, выдача сорвалась. Попробуй позже.',
      });
    } finally {
      await conn.end();
    }
  },
};
