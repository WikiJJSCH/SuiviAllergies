export type Appointment = {
  date: string;
  time: string;
  doctor: string;
  address?: string;
  phone?: string;
  email?: string;
};

export function appointmentTimes(appointment: Appointment) {
  const [year, month, day] = appointment.date.split('-').map(Number);
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(appointment.time.trim());
  if (!match) throw new Error('Heure invalide');
  const start = new Date(year, month - 1, day, Number(match[1]), Number(match[2]));
  if (start.getFullYear() !== year || start.getMonth() !== month - 1 || start.getDate() !== day) throw new Error('Date invalide');
  return { start, end: new Date(start.getTime() + 30 * 60 * 1000) };
}

const icsText = (value: string) => value.replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;');
const icsDate = (date: Date) => date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');

export function appointmentIcs(appointment: Appointment): string {
  const { start, end } = appointmentTimes(appointment);
  const description = [appointment.phone && `Téléphone : ${appointment.phone}`, appointment.email && `Courriel : ${appointment.email}`].filter(Boolean).join('\n');
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//SuiviAllergies//Rendez-vous//FR', 'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT', `UID:rdv-${appointment.date}-${appointment.time.replace(':', '')}@suiviallergies.local`,
    `DTSTAMP:${icsDate(new Date())}`, `DTSTART:${icsDate(start)}`, `DTEND:${icsDate(end)}`,
    `SUMMARY:${icsText(`Rendez-vous médical${appointment.doctor ? ` - ${appointment.doctor}` : ''}`)}`,
    `LOCATION:${icsText(appointment.address ?? '')}`, `DESCRIPTION:${icsText(description)}`,
    'END:VEVENT', 'END:VCALENDAR',
  ];
  return `${lines.join('\r\n')}\r\n`;
}
