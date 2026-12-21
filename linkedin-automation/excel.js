const ExcelJS = require('exceljs');

// Role is decided from the headline, because search also matches text elsewhere on a profile.
function roles(headline) {
  const r = [];
  const co = /\bco[\s-]?found(er|ing)\b/i;
  if (co.test(headline)) r.push('Co-founder');
  if (/\bfounder\b/i.test(headline.replace(new RegExp(co, 'gi'), ''))) r.push('Founder');
  if (/\bCEO\b|chief executive/i.test(headline)) r.push('CEO');
  if (/\bHR\b|human resources?|recruit(er|ment|ing)|talent acquisition/i.test(headline)) r.push('HR');
  return r;
}

async function writeExcel(people, XLSX) {
  const book = new ExcelJS.Workbook();
  const add = (title, rows) => {
    const sheet = book.addWorksheet(title);
    sheet.columns = [['Name', 'name', 28], ['Email', 'email', 36], ['Phone', 'phone', 20], ['Headline', 'headline', 70], ['Roles', 'roles', 22], ['Profile', 'url', 60]]
      .map(([header, key, width]) => ({ header, key, width }));
    sheet.getRow(1).font = { bold: true };
    rows.forEach(p => sheet.addRow({ ...p, roles: roles(p.headline).join(', ') }));
  };
  add('Matched', people.filter(p => roles(p.headline).length));
  add('Check manually', people.filter(p => !roles(p.headline).length));
  await book.xlsx.writeFile(XLSX);
}

module.exports = { roles, writeExcel };
