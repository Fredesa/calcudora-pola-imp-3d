import { jsPDF } from 'jspdf';
import { autoTable } from 'jspdf-autotable';
import { money, quote } from './calculator';
import type { PrintJob, Settings } from './types';

const olive: [number, number, number] = [91, 94, 69];
const terracotta: [number, number, number] = [189, 130, 112];
const cream: [number, number, number] = [250, 248, 243];
const ink: [number, number, number] = [53, 56, 46];
const clean = (text: string) => text.replace(/[\u00a0\u202f]/g, ' ');

export function createQuotePdf(jobs: PrintJob[], settings: Settings, logo: string | Uint8Array, date = new Date()) {
  if (!jobs.length) throw new Error('Añade al menos una pieza para generar el PDF.');
  if (!Number.isFinite(date.getTime())) throw new Error('La fecha de cotización no es válida.');
  const items = jobs.map(job => ({ job, data: quote(job, settings) }));
  const originalTotal = items.reduce((sum, item) => sum + item.data.total, 0);
  const roundedTotal = items.reduce((sum, item) => sum + item.data.roundedTotal, 0);
  if (!Number.isFinite(originalTotal) || !Number.isFinite(roundedTotal)) throw new Error('El total del pedido excede el rango de cálculo.');
  const doc = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
  doc.setProperties({ title: 'Cotización de impresión 3D — AMAPOLA', author: 'AMAPOLA', subject: 'Cotización en COP' });
  const formatDate = new Intl.DateTimeFormat('es-CO', { timeZone: 'America/Bogota', day: '2-digit', month: '2-digit', year: 'numeric' });
  const dateKey = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Bogota', year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
  const filename = `Cotizacion_AMAPOLA_${dateKey}.pdf`;
  const cash = (value: number, decimals = 2) => clean(money(value, decimals));
  const header = () => {
    doc.setFillColor(...cream); doc.rect(0, 0, 210, 297, 'F');
    doc.setTextColor(...ink); doc.setFont('helvetica', 'bold'); doc.setFontSize(25);
    doc.text('COTIZACIÓN', 18, 31);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(11);
    doc.text(`FECHA: ${formatDate.format(date)}`, 18, 46);
    doc.text('EMISOR: Impresiones 3D AMAPOLA', 18, 54);
    doc.setFontSize(9); doc.setTextColor(...olive);
    doc.text('MONEDA: Pesos colombianos (COP)', 18, 64);
    const image = doc.getImageProperties(logo);
    const width = 57, height = width * image.height / image.width;
    doc.addImage(logo, 'JPEG', 136, 8, width, height, 'amapola-logo');
    doc.setDrawColor(...terracotta); doc.setLineWidth(.7); doc.line(18, 83, 192, 83);
  };
  let lastY = 90;
  autoTable(doc, {
    startY: 91,
    margin: { top: 91, bottom: 35, left: 18, right: 18 },
    head: [['PRODUCTO', 'CANTIDAD', 'PRECIO', 'TOTAL']],
    body: items.map(({ job, data }) => [
      job.name.replace(/\.(stl|3mf|gcode)$/i, ''),
      String(job.quantity),
      `${cash(data.rounded, 0)}\nOriginal: ${cash(data.price)}`,
      `${cash(data.roundedTotal, 0)}\nOriginal: ${cash(data.total)}`,
    ]),
    foot: [['TOTAL DEL PEDIDO', '', '', cash(roundedTotal, 0)]],
    showFoot: 'lastPage',
    theme: 'grid',
    styles: { font: 'helvetica', fontSize: 8.5, textColor: ink, lineColor: [198, 192, 178], lineWidth: .2, cellPadding: 3, minCellHeight: 14, valign: 'middle', overflow: 'linebreak' },
    headStyles: { fillColor: olive, textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 9 },
    footStyles: { fillColor: olive, textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 10 },
    alternateRowStyles: { fillColor: [243, 240, 231] },
    columnStyles: {
      0: { cellWidth: 82 },
      1: { cellWidth: 20, halign: 'center' },
      2: { cellWidth: 36, halign: 'right' },
      3: { cellWidth: 36, halign: 'right' },
    },
    willDrawPage: header,
    didDrawPage: data => { lastY = data.cursor?.y ?? 90; },
  });
  if (lastY + 40 > 265) { doc.addPage(); header(); lastY = 91; }
  doc.setFont('helvetica', 'normal'); doc.setFontSize(10); doc.setTextColor(...ink);
  doc.text(`Total original del pedido: ${cash(originalTotal)}`, 18, lastY + 13);
  doc.text(`Ajuste por redondeo: ${cash(roundedTotal - originalTotal)}`, 18, lastY + 21);
  doc.setFontSize(8.5); doc.setTextColor(...olive);
  doc.text(`Precios unitarios y totales incluyen IVA del ${settings.tax}%.`, 18, lastY + 31);
  doc.text('Precio principal redondeado hacia arriba al siguiente múltiplo de $1.000 COP.', 18, lastY + 37);
  for (let page = 1; page <= doc.getNumberOfPages(); page++) {
    doc.setPage(page); doc.setFontSize(8); doc.setTextColor(...olive);
    doc.text(`AMAPOLA · Impresiones 3D`, 18, 282);
    doc.text(`Página ${page} de ${doc.getNumberOfPages()}`, 192, 282, { align: 'right' });
  }
  return { doc, filename, originalTotal, roundedTotal };
}
