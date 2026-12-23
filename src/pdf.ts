import { jsPDF } from 'jspdf';
import { autoTable } from 'jspdf-autotable';
import { money, quote } from './calculator';
import { quoteProductName, unitRoundedForTier, type PriceTierKey } from './pricingTiers';
import type { PrintJob, Settings } from './types';

const olive: [number, number, number] = [91, 94, 69];
const terracotta: [number, number, number] = [189, 130, 112];
const cream: [number, number, number] = [250, 248, 243];
const ink: [number, number, number] = [53, 56, 46];
const clean = (text: string) => text.replace(/[\u00a0\u202f]/g, ' ');

function logoFormat(logo: string | Uint8Array): 'PNG' | 'JPEG' {
  if (typeof logo === 'string') return logo.includes('image/png') ? 'PNG' : 'JPEG';
  if (logo.length >= 4 && logo[0] === 0x89 && logo[1] === 0x50 && logo[2] === 0x4e && logo[3] === 0x47) return 'PNG';
  return 'JPEG';
}

function fitLogoBox(imageWidth: number, imageHeight: number, boxWidth: number, boxHeight: number) {
  const ratio = imageWidth / imageHeight;
  const boxRatio = boxWidth / boxHeight;
  if (ratio >= boxRatio) {
    const width = boxWidth;
    return { width, height: width / ratio };
  }
  const height = boxHeight;
  return { width: height * ratio, height };
}

export function createQuotePdf(
  jobs: PrintJob[],
  settings: Settings,
  logo: string | Uint8Array,
  date = new Date(),
  priceTier: PriceTierKey = 'estandar',
) {
  if (!jobs.length) throw new Error('Añade al menos una pieza para generar el PDF.');
  if (!Number.isFinite(date.getTime())) throw new Error('La fecha de cotización no es válida.');
  const items = jobs.map(job => ({ job, data: quote(job, settings) }));
  const originalTotal = items.reduce((sum, item) => sum + item.data.total, 0);
  const roundedTotal = items.reduce((sum, item) => {
    const unit = unitRoundedForTier(item.data.rounded, priceTier);
    return sum + unit * item.job.quantity;
  }, 0);
  if (!Number.isFinite(originalTotal) || !Number.isFinite(roundedTotal)) throw new Error('El total del pedido excede el rango de cálculo.');
  const doc = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
  doc.setProperties({ title: 'Cotización de impresión 3D — AMAPOLA', author: 'AMAPOLA', subject: 'Cotización AMAPOLA' });
  const formatDate = new Intl.DateTimeFormat('es-CO', { timeZone: 'America/Bogota', day: '2-digit', month: '2-digit', year: 'numeric' });
  const dateKey = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Bogota', year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
  const filename = `Cotizacion_AMAPOLA_${dateKey}.pdf`;
  const cash = (value: number, decimals = 2) => clean(money(value, decimals));
  const logoBox = { w: 52, h: 50 };
  const image = doc.getImageProperties(logo);
  const format = logoFormat(logo);
  const fitted = fitLogoBox(image.width, image.height, logoBox.w, logoBox.h);
  const logoX = 210 - 18 - fitted.width;
  const logoY = 10 + (logoBox.h - fitted.height) / 2;
  const header = () => {
    doc.setFillColor(...cream);
    doc.rect(0, 0, 210, 297, 'F');
    doc.setTextColor(...ink);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(25);
    doc.text('COTIZACIÓN', 18, 31);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(11);
    doc.text(`FECHA: ${formatDate.format(date)}`, 18, 46);
    doc.text('EMISOR: Impresiones 3D AMAPOLA', 18, 54);
    doc.addImage(logo, format, logoX, logoY, fitted.width, fitted.height, 'amapola-logo', 'FAST');
    doc.setDrawColor(...terracotta);
    doc.setLineWidth(.7);
    doc.line(18, 70, 192, 70);
  };
  let lastY = 78;
  autoTable(doc, {
    startY: 78,
    margin: { top: 78, bottom: 35, left: 18, right: 18 },
    head: [['PRODUCTO', 'CANTIDAD', 'PRECIO', 'TOTAL']],
    body: items.map(({ job, data }) => {
      const unit = unitRoundedForTier(data.rounded, priceTier);
      return [
        quoteProductName(job.name),
        String(job.quantity),
        cash(unit, 0),
        cash(unit * job.quantity, 0),
      ];
    }),
    foot: [['TOTAL DEL PEDIDO', '', '', cash(roundedTotal, 0)]],
    showFoot: 'lastPage',
    theme: 'grid',
    styles: { font: 'helvetica', fontSize: 8.5, textColor: ink, lineColor: [198, 192, 178], lineWidth: .2, cellPadding: 3, minCellHeight: 12, valign: 'middle', overflow: 'linebreak' },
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
    didDrawPage: data => { lastY = data.cursor?.y ?? 78; },
  });
  if (lastY + 28 > 265) {
    doc.addPage();
    header();
    lastY = 78;
  }
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(...olive);
  doc.text(`Precios con IVA del ${settings.tax}% incluido.`, 18, lastY + 12);
  for (let page = 1; page <= doc.getNumberOfPages(); page++) {
    doc.setPage(page);
    doc.setFontSize(8);
    doc.setTextColor(...olive);
    doc.text('AMAPOLA · Impresiones 3D', 18, 282);
    doc.text(`Página ${page} de ${doc.getNumberOfPages()}`, 192, 282, { align: 'right' });
  }
  return { doc, filename, originalTotal, roundedTotal };
}