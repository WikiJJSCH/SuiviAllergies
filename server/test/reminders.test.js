const test = require('node:test');
const assert = require('node:assert/strict');
const { reminderDate } = require('../src/reminders');
const { appointmentFeed } = require('../src/calendar');

test('rappel après le délai configuré, puis arrêt après deux heures', () => {
  assert.equal(reminderDate(new Date('2026-06-01T07:29:00Z'), 'Europe/Paris', '08:00', 90), null);
  assert.equal(reminderDate(new Date('2026-06-01T07:30:00Z'), 'Europe/Paris', '08:00', 90), '2026-06-01');
  assert.equal(reminderDate(new Date('2026-06-01T09:30:00Z'), 'Europe/Paris', '08:00', 90), null);
});

test('rappel franchissant minuit associé au jour de prise précédent', () => {
  assert.equal(reminderDate(new Date('2026-06-01T22:15:00Z'), 'Europe/Paris', '23:30', 45), '2026-06-01');
});

test('calendrier des rendez-vous utilise une heure locale flottante', () => {
  const feed = appointmentFeed({ profile: { medecin: 'Dr Martin', adresse: 'Paris' }, jours: { '2026-06-01': { rdvHeure: '14:30', rdvMedecin: '' } } });
  assert.match(feed, /DTSTART:20260601T143000/);
  assert.match(feed, /SUMMARY:Rendez-vous médical - Dr Martin/);
});
