import Papa from 'papaparse';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';
import { ReconciliationResult } from './reconciliation';
import { formatCurrency, formatDate } from './utils';

export const exportToCSV = (results: ReconciliationResult[]) => {
  const csvData = results.map(r => ({
    'Transaction Date': formatDate(r.transaction.date),
    'Transaction Description': r.transaction.description,
    'Transaction Amount': r.transaction.amount,
    'Invoice Date': r.invoice ? formatDate(r.invoice.date) : 'N/A',
    'Invoice Client': r.invoice ? r.invoice.client_name : 'N/A',
    'Invoice Amount': r.invoice ? r.invoice.amount : 'N/A',
    'Status': r.status.replace(/_/g, ' ').toUpperCase(),
    'Reason': r.reason
  }));

  const csv = Papa.unparse(csvData);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const link = document.createElement('a');
  const url = URL.createObjectURL(blob);
  link.setAttribute('href', url);
  link.setAttribute('download', `reconciliation_report_${new Date().toISOString().split('T')[0]}.csv`);
  link.style.visibility = 'hidden';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
};

export const exportToExcel = (results: ReconciliationResult[]) => {
  const excelData = results.map(r => ({
    'Transaction Date': formatDate(r.transaction.date),
    'Transaction Description': r.transaction.description,
    'Transaction Amount': r.transaction.amount,
    'Invoice Date': r.invoice ? formatDate(r.invoice.date) : 'N/A',
    'Invoice Client': r.invoice ? r.invoice.client_name : 'N/A',
    'Invoice Amount': r.invoice ? r.invoice.amount : 'N/A',
    'Status': r.status.replace(/_/g, ' ').toUpperCase(),
    'Reason': r.reason
  }));

  const worksheet = XLSX.utils.json_to_sheet(excelData);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, "Reconciliation Report");
  
  // Auto-size columns
  const maxWidths = Object.keys(excelData[0] || {}).map(key => {
    return Math.max(
      key.length,
      ...excelData.map(row => String((row as any)[key]).length)
    );
  });
  worksheet['!cols'] = maxWidths.map(w => ({ wch: w + 2 }));

  XLSX.writeFile(workbook, `reconciliation_report_${new Date().toISOString().split('T')[0]}.xlsx`);
};

export const exportToPDF = (results: ReconciliationResult[]) => {
  const doc = new jsPDF();
  
  // Add title
  doc.setFontSize(20);
  doc.text('Reconciliation Report', 14, 22);
  doc.setFontSize(11);
  doc.setTextColor(100);
  doc.text(`Generated on: ${new Date().toLocaleString()}`, 14, 30);
  
  // Define table columns
  const tableColumn = [
    "Transaction", 
    "Invoice Details", 
    "Amount", 
    "Status"
  ];
  
  // Define table rows
  const tableRows = results.map(r => [
    `${r.transaction.description}\n${formatDate(r.transaction.date)}`,
    r.invoice ? `${r.invoice.client_name}\n${formatDate(r.invoice.date)}` : 'No invoice found',
    formatCurrency(r.transaction.amount),
    r.status.replace(/_/g, ' ').toUpperCase()
  ]);

  // Generate table
  autoTable(doc, {
    head: [tableColumn],
    body: tableRows,
    startY: 40,
    theme: 'striped',
    headStyles: { fillColor: [37, 99, 235] }, // blue-600
    styles: { fontSize: 9, cellPadding: 4 },
    columnStyles: {
      0: { cellWidth: 50 },
      1: { cellWidth: 50 },
      2: { cellWidth: 30 },
      3: { cellWidth: 50 }
    }
  });

  doc.save(`reconciliation_report_${new Date().toISOString().split('T')[0]}.pdf`);
};
