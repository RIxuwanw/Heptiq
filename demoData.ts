import { BankTransaction, Invoice } from './reconciliation';

export const demoBankData: BankTransaction[] = [
  { id: 'bank-demo-1', date: '2026-03-01', amount: 1500.00, description: 'ACME CORP PAYMENT' },
  { id: 'bank-demo-2', date: '2026-03-05', amount: 2450.50, description: 'GLOBEX SOLUTIONS' },
  { id: 'bank-demo-3', date: '2026-03-10', amount: 890.00, description: 'STARK INDUSTRIES' },
  { id: 'bank-demo-4', date: '2026-03-12', amount: 1200.00, description: 'WAYNE ENTERPRISES' },
  { id: 'bank-demo-5', date: '2026-03-15', amount: 350.00, description: 'DAILY BUGLE' },
  { id: 'bank-demo-6', date: '2026-03-18', amount: 2450.50, description: 'GLOBEX SOLUTIONS' }, // Potential duplicate
  { id: 'bank-demo-7', date: '2026-03-20', amount: 5000.00, description: 'OSCORP INC' },
  { id: 'bank-demo-8', date: '2026-03-22', amount: 150.00, description: 'CENTRAL COFFEE' }, // Missing invoice
];

export const demoInvoiceData: Invoice[] = [
  { id: 'inv-demo-1', date: '2026-03-01', amount: 1500.00, client_name: 'Acme Corp' },
  { id: 'inv-demo-2', date: '2026-03-04', amount: 2450.50, client_name: 'Globex Solutions' },
  { id: 'inv-demo-3', date: '2026-03-09', amount: 890.00, client_name: 'Stark Industries' },
  { id: 'inv-demo-4', date: '2026-03-12', amount: 1250.00, client_name: 'Wayne Enterprises' }, // Amount mismatch
  { id: 'inv-demo-5', date: '2026-03-14', amount: 350.00, client_name: 'Daily Bugle' },
  { id: 'inv-demo-6', date: '2026-03-20', amount: 5000.00, client_name: 'Oscorp Inc' },
];
