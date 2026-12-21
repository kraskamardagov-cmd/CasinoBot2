import { SlashCommandBuilder, EmbedBuilder, MessageFlags } from 'discord.js';
import { getComprehensiveLeaderboard } from '../db.js';

export const data = new SlashCommandBuilder()
  .setName('leaderboard')
  .setDescription('Паутина Логова: все охотники и их добыча')
  .addIntegerOption(option =>
    option.setName('limit')
      .setDescription('Сколько охотников показать (5-30)')
      .setRequired(false)
      .setMinValue(5)
      .setMaxValue(30)
  );

export async function execute(interaction, config) {
  const moneda = config?.casino?.moneda || '🕸️';
  const limit = interaction.options.getInteger('limit') || 15;

  let data;
  try {
    data = await getComprehensiveLeaderboard(limit);
  } catch (error) {
    console.error('Ошибка загрузки рейтинга:', error);
    return interaction.reply({ content: '🕸️ Сеть не выдаёт список. Попробуй ещё раз.', flags: MessageFlags.Ephemeral });
  }

  if (!data || data.length === 0) {
    return interaction.reply({
      content: '🕸️ Паутина пока пуста. Стань первым, чьё имя вплетётся в нити!',
      flags: MessageFlags.Ephemeral
    });
  }

  const medals = ['👑', '🕸️', '🧵'];
  const lines = [];

  for (let i = 0; i < data.length; i++) {
    let username = 'Охотник';
    try {
      const user = await interaction.client.users.fetch(data[i].userId);
      username = user.username;
    } catch {}

    const place = i < 3 ? medals[i] : `**${i + 1}.**`;
    const money = (data[i].hand || 0) + (data[i].bank || 0);

    lines.push(`${place} **${username}**\n└ 🪰 Добыча: **${money.toLocaleString('ru-RU')} ${moneda}**`);
  }

  let text = lines.join('\n');
  if (text.length > 4000) {
    text = text.slice(0, 3997) + '…';
  }

  const embed = new EmbedBuilder()
    .setTitle('🕸️ Логово паука | Паутина охотников')
    .setDescription(`Топ-${data.length} по всей добыче\n\n${text}`)
    .setColor(0x1a1a2e)
    .setTimestamp();

  await interaction.reply({ embeds: [embed] });
}

