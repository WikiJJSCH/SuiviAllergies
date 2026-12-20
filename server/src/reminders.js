function zonedParts(now, timeZone) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(now);
  const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return { date: `${values.year}-${values.month}-${values.day}`, minute: Number(values.hour) * 60 + Number(values.minute) };
}

function reminderDate(now, timeZone, hour, delayMinutes) {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(hour) || !Number.isInteger(delayMinutes) || delayMinutes < 5 || delayMinutes > 1440) return null;
  const { date, minute } = zonedParts(now, timeZone);
  const [hours, minutes] = hour.split(':').map(Number);
  const dueMinute = hours * 60 + minutes + delayMinutes;
  if (minute >= dueMinute && minute < dueMinute + 120) return date;
  if (dueMinute >= 1440 && minute < dueMinute - 1440 + 120 && minute >= dueMinute - 1440) {
    const [year, month, day] = date.split('-').map(Number);
    const previous = new Date(Date.UTC(year, month - 1, day - 1));
    return previous.toISOString().slice(0, 10);
  }
  return null;
}

module.exports = { reminderDate };
