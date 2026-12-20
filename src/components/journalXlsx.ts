import { strToU8, zipSync } from 'fflate';

type Day = {
  prise?: 'faite' | 'oubliée'; symptomatique?: boolean; symptomes?: string[];
  note?: string; rdvHeure?: string; rdvMedecin?: string;
};
type Profile = {
  nom: string; allergene: string; dose: string; heure: string; medecin: string;
  telephone?: string; email?: string; adresse?: string;
};
type Data = { profile: Profile; jours: Record<string, Day> };

const xml = (value: string) => value
  .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
  .replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[char] ?? char));

const column = (index: number) => {
  let name = '';
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) name = String.fromCharCode(65 + (n - 1) % 26) + name;
  return name;
};

const sheetXml = (rows: string[][], widths: number[]) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <cols>${widths.map((width, i) => `<col min="${i + 1}" max="${i + 1}" width="${width}" customWidth="1"/>`).join('')}</cols>
  <sheetData>${rows.map((row, rowIndex) => `<row r="${rowIndex + 1}">${row.map((value, colIndex) => `<c r="${column(colIndex)}${rowIndex + 1}" t="inlineStr"><is><t xml:space="preserve">${xml(value)}</t></is></c>`).join('')}</row>`).join('')}</sheetData>
</worksheet>`;

export function journalXlsx(data: Data): Uint8Array {
  const days = Object.entries(data.jours)
    .filter(([, day]) => day.prise || day.symptomatique || day.symptomes?.length || day.note || day.rdvMedecin || day.rdvHeure)
    .sort(([a], [b]) => b.localeCompare(a));
  const journal = [
    ['Date', 'Prise du traitement', 'Traitement symptomatique', 'Symptômes', 'Notes', 'Heure du RDV', 'Médecin ou lieu'],
    ...days.map(([date, day]) => [
      date,
      day.prise === 'faite' ? 'Effectuée' : day.prise === 'oubliée' ? 'Oubliée' : 'Non renseignée',
      day.symptomatique ? 'Pris' : 'Non renseigné',
      (day.symptomes ?? []).join(', '), day.note ?? '', day.rdvHeure ?? '', day.rdvMedecin ?? '',
    ]),
  ];
  const p = data.profile;
  const treatment = [
    ['Information', 'Valeur'],
    ['Traitement', p.nom], ['Allergène', p.allergene], ['Dose prescrite', p.dose],
    ['Heure habituelle', p.heure], ['Médecin prescripteur', p.medecin],
    ['Téléphone du médecin', p.telephone ?? ''], ['Courriel du médecin', p.email ?? ''],
    ['Adresse du cabinet', p.adresse ?? ''],
  ];
  const parts = {
    '[Content_Types].xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`,
    '_rels/.rels': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Journal" sheetId="1" r:id="rId1"/><sheet name="Traitement" sheetId="2" r:id="rId2"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/></Relationships>`,
    'xl/worksheets/sheet1.xml': sheetXml(journal, [14, 23, 24, 28, 48, 17, 30]),
    'xl/worksheets/sheet2.xml': sheetXml(treatment, [25, 45]),
  };
  return zipSync(Object.fromEntries(Object.entries(parts).map(([name, value]) => [name, strToU8(value)])), { level: 6 });
}
