// Small ASCII text PDF. Build its own cross-reference table so the real PDF
// parser, page markers and extracted source are tested without external files.
export function pdf(sentence, header = 'Research methods and assumptions.') {
  const content = text => {
    const stream = 'BT /F1 10 Tf 24 720 Td (' + text + ') Tj ET';
    return '<< /Length ' + stream.length + ' >>\nstream\n' + stream + '\nendstream';
  };
  const page = id => '<< /Type /Page /Parent 2 0 R /Contents ' + id + ' 0 R >>';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R 6 0 R] /Count 2 /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> >>',
    page(5),
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    content(header),
    page(7),
    content(sentence),
  ];
  let doc = '%PDF-1.4\n';
  const xref = ['0000000000 65535 f '];
  for (const [i, object] of objects.entries()) {
    xref.push(String(doc.length).padStart(10, '0') + ' 00000 n ');
    doc += (i + 1) + ' 0 obj\n' + object + '\nendobj\n';
  }
  const offset = doc.length;
  return Buffer.from(doc + 'xref\n0 ' + xref.length + '\n' + xref.join('\n') +
    '\ntrailer\n<< /Size ' + xref.length + ' /Root 1 0 R >>\nstartxref\n' + offset + '\n%%EOF\n');
}
