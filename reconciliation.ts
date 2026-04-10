import { parse, differenceInDays, isValid, parseISO, format } from "date-fns";
import Fuse from "fuse.js";

export interface BankTransaction {
  date: string;
  amount: number;
  description: string;
  id?: string;
}

export interface Invoice {
  date: string;
  amount: number;
  client_name: string;
  id?: string;
}

export type MatchStatus = 'high_confidence' | 'possible' | 'missing_invoice' | 'duplicate_suspected' | 'partial_match' | 'needs_review';
export type ConfidenceLevel = 'High' | 'Medium' | 'Low';
export type TransactionType = 'UPI' | 'NEFT' | 'IMPS' | 'RTGS' | 'CARD' | 'CASH' | 'OTHER';

export interface ReconciliationRule {
  id: string;
  name: string;
  type: 'keyword' | 'recurring' | 'tolerance';
  active: boolean;
  config: {
    keyword?: string;
    clientId?: string;
    clientName?: string;
    amount?: number;
    tolerancePercent?: number;
    descriptionPattern?: string;
  };
}

export interface MatchDetails {
  amountDiff: number;
  amountDiffPercent: number;
  dateDiffDays: number;
  nameSimilarity: number;
  matchType: 'exact' | 'fuzzy' | 'smart';
}

export interface ReconciliationResult {
  transaction: BankTransaction;
  invoice?: Invoice;
  status: MatchStatus;
  confidence: number; // 0 to 100
  confidenceLevel: ConfidenceLevel;
  reason: string;
  explanation: string;
  category: TransactionType;
  matchDetails?: MatchDetails;
  suggestedInvoices?: Invoice[];
  linkedInvoices?: Invoice[]; // For combined payments
}

// --- Normalization Helpers ---

function normalizeText(text: string): string {
  if (!text) return "";
  return text
    .toLowerCase()
    .replace(/[^\w\s]/gi, " ") // Replace special characters with space
    .trim()
    .replace(/\s+/g, " "); // Normalize spaces
}

function normalizeCompanyName(name: string): string {
  if (!name) return "";
  let normalized = normalizeText(name);
  
  const suffixes = [
    "pvt", "ltd", "private", "limited", "services", "enterprise", "enterprises",
    "corp", "corporation", "inc", "incorporated", "llp", "llc", "solutions", "traders",
    "india", "global", "systems", "technologies", "tech", "group", "co", "company"
  ];
  
  const words = normalized.split(" ");
  const filteredWords = words.filter(word => !suffixes.includes(word));
  
  // If we filtered out everything, return the original normalized string
  return filteredWords.length > 0 ? filteredWords.join(" ") : normalized;
}

function normalizeNumeric(value: any): number {
  if (typeof value === 'number') return value;
  if (!value) return 0;
  const str = String(value).replace(/[^\d.-]/g, '');
  const num = parseFloat(str);
  return isNaN(num) ? 0 : num;
}

function parseFlexibleDate(dateStr: string): Date | null {
  if (!dateStr) return null;
  
  // Try ISO first
  const isoDate = parseISO(dateStr);
  if (isValid(isoDate)) return isoDate;

  const formats = [
    "dd/MM/yyyy",
    "MM/dd/yyyy",
    "yyyy-MM-dd",
    "dd-MM-yyyy",
    "MMM dd, yyyy",
    "dd MMM yyyy",
    "d/M/yyyy",
    "M/d/yyyy",
    "yyyy/MM/dd"
  ];

  for (const fmt of formats) {
    try {
      const parsed = parse(dateStr, fmt, new Date());
      if (isValid(parsed)) return parsed;
    } catch (e) {
      // Continue to next format
    }
  }

  // Last resort: native Date constructor
  const nativeDate = new Date(dateStr);
  return isValid(nativeDate) ? nativeDate : null;
}

// Levenshtein distance implementation for name similarity
function levenshteinDistance(s1: string, s2: string): number {
  const len1 = s1.length;
  const len2 = s2.length;
  const matrix = Array.from({ length: len1 + 1 }, () => Array(len2 + 1).fill(0));

  for (let i = 0; i <= len1; i++) matrix[i][0] = i;
  for (let j = 0; j <= len2; j++) matrix[0][j] = j;

  for (let i = 1; i <= len1; i++) {
    for (let j = 1; j <= len2; j++) {
      const cost = s1[i - 1] === s2[j - 1] ? 0 : 1;
      matrix[i][j] = Math.min(
        matrix[i - 1][j] + 1,
        matrix[i][j - 1] + 1,
        matrix[i - 1][j - 1] + cost
      );
    }
  }

  const maxLen = Math.max(len1, len2);
  if (maxLen === 0) return 1.0;
  return 1 - matrix[len1][len2] / maxLen;
}

function calculateSimilarity(str1: string, str2: string): number {
  const s1 = normalizeCompanyName(str1);
  const s2 = normalizeCompanyName(str2);
  
  if (s1 === s2) return 1.0;
  if (s1.includes(s2) || s2.includes(s1)) return 0.95;
  
  // Core keyword extraction
  const words1 = s1.split(" ").filter(w => w.length > 2);
  const words2 = s2.split(" ").filter(w => w.length > 2);
  
  const intersection = words1.filter(w => words2.includes(w));
  if (intersection.length > 0 && (intersection.length / Math.min(words1.length, words2.length)) > 0.6) {
    return 0.85 + (0.1 * (intersection.length / Math.max(words1.length, words2.length)));
  }

  // Levenshtein as fallback
  return levenshteinDistance(s1, s2);
}

function categorizeTransaction(description: string): TransactionType {
  const desc = description.toUpperCase();
  if (desc.includes('UPI') || desc.includes('VPA')) return 'UPI';
  if (desc.includes('NEFT')) return 'NEFT';
  if (desc.includes('IMPS')) return 'IMPS';
  if (desc.includes('RTGS')) return 'RTGS';
  if (desc.includes('CARD') || desc.includes('POS') || desc.includes('VISA') || desc.includes('MASTERCARD')) return 'CARD';
  if (desc.includes('CASH')) return 'CASH';
  return 'OTHER';
}

function getConfidenceLevel(score: number): ConfidenceLevel {
  if (score >= 90) return 'High';
  if (score >= 70) return 'Medium';
  return 'Low';
}

// --- Constants for Scoring ---
const CONFIDENCE_THRESHOLD_REVIEW = 75;
const WEIGHT_NAME = 0.4;
const WEIGHT_AMOUNT = 0.4;
const WEIGHT_DATE = 0.2;

interface CleanBankTransaction extends BankTransaction {
  parsedDate: Date | null;
  normDesc: string;
  coreName: string;
}

interface CleanInvoice extends Invoice {
  parsedDate: Date | null;
  normName: string;
  coreName: string;
}

export function reconcile(
  bankData: BankTransaction[], 
  invoiceData: Invoice[],
  customRules: ReconciliationRule[] = []
): ReconciliationResult[] {
  const results: ReconciliationResult[] = [];
  const matchedInvoiceIds = new Set<string>();
  
  // Track remaining balance for split payments
  const invoiceBalances = new Map<string, number>();

  // Active rules
  const keywordRules = customRules.filter(r => r.active && r.type === 'keyword');
  const recurringRules = customRules.filter(r => r.active && r.type === 'recurring');
  const toleranceRule = customRules.find(r => r.active && r.type === 'tolerance');
  const partialTolerance = toleranceRule?.config?.tolerancePercent || 0.01; // Default 1%

  // Pre-process and clean data
  const cleanBank: CleanBankTransaction[] = bankData
    .filter(t => t && typeof t.amount === 'number' && !isNaN(t.amount))
    .map((t, i) => {
      const dateStr = t.date || "";
      const desc = t.description || "";
      return { 
        ...t, 
        id: t.id || `bank-${i}`,
        amount: normalizeNumeric(t.amount),
        parsedDate: parseFlexibleDate(dateStr),
        normDesc: normalizeText(desc),
        coreName: normalizeCompanyName(desc)
      };
    });

  const cleanInvoices: CleanInvoice[] = invoiceData
    .filter(inv => inv && typeof inv.amount === 'number' && !isNaN(inv.amount))
    .map((inv, i) => {
      const id = inv.id || `inv-${i}`;
      const dateStr = inv.date || "";
      const clientName = inv.client_name || "";
      const amount = normalizeNumeric(inv.amount);
      invoiceBalances.set(id, amount);
      return { 
        ...inv, 
        id,
        amount,
        parsedDate: parseFlexibleDate(dateStr),
        normName: normalizeText(clientName),
        coreName: normalizeCompanyName(clientName)
      };
    });

  const fuse = new Fuse(cleanInvoices, {
    keys: ['client_name', 'coreName'],
    threshold: 0.4,
    includeScore: true,
  });

  for (const transaction of cleanBank) {
    let bestMatch: ReconciliationResult | null = null;
    const category = categorizeTransaction(transaction.description);

    // --- LAYER 0: Custom User Rules (Priority) ---
    for (const rule of keywordRules) {
      if (rule.config.keyword && transaction.normDesc.includes(normalizeText(rule.config.keyword))) {
        // Find invoice for this client
        const targetInvoice = cleanInvoices.find(inv => 
          !matchedInvoiceIds.has(inv.id!) && 
          (inv.id === rule.config.clientId || inv.normName.includes(normalizeText(rule.config.clientName || ""))) &&
          Math.abs(inv.amount - transaction.amount) / transaction.amount <= partialTolerance
        );

        if (targetInvoice) {
          bestMatch = {
            transaction,
            invoice: targetInvoice,
            status: 'high_confidence',
            confidence: 98,
            confidenceLevel: 'High',
            reason: `Custom Rule: ${rule.name}`,
            explanation: `Rule Applied: "${rule.name}". Matched keyword "${rule.config.keyword}" to client "${targetInvoice.client_name}".`,
            category,
            matchDetails: {
              amountDiff: Math.abs(targetInvoice.amount - transaction.amount),
              amountDiffPercent: Math.abs(targetInvoice.amount - transaction.amount) / transaction.amount,
              dateDiffDays: 0,
              nameSimilarity: 1.0,
              matchType: 'smart'
            }
          };
          break;
        }
      }
    }

    if (!bestMatch) {
      for (const rule of recurringRules) {
        if (rule.config.descriptionPattern && transaction.normDesc.includes(normalizeText(rule.config.descriptionPattern))) {
          const targetInvoice = cleanInvoices.find(inv => 
            !matchedInvoiceIds.has(inv.id!) && 
            (inv.id === rule.config.clientId || inv.normName.includes(normalizeText(rule.config.clientName || ""))) &&
            (rule.config.amount ? Math.abs(inv.amount - rule.config.amount) < 0.01 : true)
          );

          if (targetInvoice) {
            bestMatch = {
              transaction,
              invoice: targetInvoice,
              status: 'high_confidence',
              confidence: 95,
              confidenceLevel: 'High',
              reason: `Recurring Rule: ${rule.name}`,
              explanation: `Recurring Pattern: "${rule.name}". Automatically matched based on description pattern "${rule.config.descriptionPattern}".`,
              category,
              matchDetails: {
                amountDiff: Math.abs(targetInvoice.amount - transaction.amount),
                amountDiffPercent: Math.abs(targetInvoice.amount - transaction.amount) / transaction.amount,
                dateDiffDays: 0,
                nameSimilarity: 1.0,
                matchType: 'smart'
              }
            };
            break;
          }
        }
      }
    }

    // --- LAYER 1: Exact Match (High Confidence) ---
    const exactAmountMatches = cleanInvoices.filter(inv => 
      !matchedInvoiceIds.has(inv.id!) &&
      Math.abs(inv.amount - transaction.amount) < 0.01
    );

    for (const inv of exactAmountMatches) {
      if (transaction.parsedDate && inv.parsedDate) {
        const dayDiff = Math.abs(differenceInDays(transaction.parsedDate, inv.parsedDate));
        const nameSimilarity = calculateSimilarity(transaction.description, inv.client_name);
        
        if (dayDiff <= 2 && nameSimilarity > 0.9) {
          // Dynamic scoring for exact amount matches
          const dateScore = (1 - dayDiff / 2) * 100;
          const nameScore = nameSimilarity * 100;
          const score = (nameScore * 0.5) + (dateScore * 0.5);
          const finalScore = Math.max(90, Math.min(100, score));

          bestMatch = {
            transaction,
            invoice: inv,
            status: 'high_confidence',
            confidence: Math.round(finalScore),
            confidenceLevel: 'High',
            reason: 'Exact Match Found',
            explanation: `Matched: Amount ${transaction.amount} matches exactly. Date is within ${dayDiff} day(s) and name similarity is very high (${Math.round(nameSimilarity * 100)}%).`,
            category,
            matchDetails: {
              amountDiff: 0,
              amountDiffPercent: 0,
              dateDiffDays: dayDiff,
              nameSimilarity,
              matchType: 'exact'
            }
          };
          break;
        }
      }
    }

    // --- LAYER 2: Fuzzy Match (Medium Confidence) ---
    if (!bestMatch) {
      const fuzzyResults = fuse.search(transaction.description);
      
      for (const fuseResult of fuzzyResults) {
        const inv = fuseResult.item;
        if (matchedInvoiceIds.has(inv.id!)) continue;

        const amountDiff = Math.abs(inv.amount - transaction.amount);
        const amountDiffPercent = amountDiff / transaction.amount;
        const nameSimilarity = 1 - (fuseResult.score || 0);
        
        let dayDiff = 100;
        if (transaction.parsedDate && inv.parsedDate) {
          dayDiff = Math.abs(differenceInDays(transaction.parsedDate, inv.parsedDate));
        }

        // Fuzzy criteria: Date ±5 days, Amount ±5%, Name similarity > 0.7
        if (amountDiffPercent <= 0.05 && dayDiff <= 5 && nameSimilarity > 0.7) {
          const score = (nameSimilarity * 100 * WEIGHT_NAME) + 
                        ((1 - amountDiffPercent / 0.05) * 100 * WEIGHT_AMOUNT) + 
                        ((1 - dayDiff / 5) * 100 * WEIGHT_DATE);
          
          const finalScore = Math.max(65, Math.min(89, score));
          
          bestMatch = {
            transaction,
            invoice: inv,
            status: 'possible',
            confidence: Math.round(finalScore),
            confidenceLevel: getConfidenceLevel(finalScore),
            reason: 'Fuzzy Match Detected',
            explanation: `Matched: Name similarity is ${Math.round(nameSimilarity * 100)}%. Amount differs by ${amountDiff.toFixed(2)} (${(amountDiffPercent * 100).toFixed(1)}%). Date is within ${dayDiff} day(s).`,
            category,
            matchDetails: {
              amountDiff,
              amountDiffPercent,
              dateDiffDays: dayDiff,
              nameSimilarity,
              matchType: 'fuzzy'
            }
          };
          break;
        }
      }
    }

    // --- LAYER 3: Smart Match (Advanced) ---
    if (!bestMatch) {
      const fuzzyResults = fuse.search(transaction.description);
      const topNameMatches = fuzzyResults.filter(r => (1 - (r.score || 0)) > 0.8).map(r => r.item);

      // 3.1 Combined Payments (One transaction, multiple invoices)
      if (topNameMatches.length > 1) {
        const availableInvoices = topNameMatches.filter(inv => !matchedInvoiceIds.has(inv.id!));
        
        // Try combinations of 2 invoices
        for (let i = 0; i < availableInvoices.length; i++) {
          for (let j = i + 1; j < availableInvoices.length; j++) {
            const sum2 = availableInvoices[i].amount + availableInvoices[j].amount;
            if (Math.abs(sum2 - transaction.amount) < 0.05) {
              const nameSimilarity = calculateSimilarity(transaction.description, availableInvoices[i].client_name);
              const score = 85 + (nameSimilarity * 10);
              
              bestMatch = {
                transaction,
                invoice: availableInvoices[i],
                linkedInvoices: [availableInvoices[j]],
                status: 'high_confidence',
                confidence: Math.round(score),
                confidenceLevel: getConfidenceLevel(score),
                reason: 'Combined Payment (2 Invoices)',
                explanation: `Smart Match: This payment of ${transaction.amount} exactly covers two invoices for "${availableInvoices[i].client_name}" (${availableInvoices[i].amount} + ${availableInvoices[j].amount}).`,
                category,
                matchDetails: { amountDiff: 0, amountDiffPercent: 0, dateDiffDays: 0, nameSimilarity, matchType: 'smart' }
              };
              matchedInvoiceIds.add(availableInvoices[i].id!);
              matchedInvoiceIds.add(availableInvoices[j].id!);
              break;
            }
          }
          if (bestMatch) break;
        }

        // Try combinations of 3 invoices if not matched yet
        if (!bestMatch && availableInvoices.length >= 3) {
          for (let i = 0; i < availableInvoices.length; i++) {
            for (let j = i + 1; j < availableInvoices.length; j++) {
              for (let k = j + 1; k < availableInvoices.length; k++) {
                const sum3 = availableInvoices[i].amount + availableInvoices[j].amount + availableInvoices[k].amount;
                if (Math.abs(sum3 - transaction.amount) < 0.05) {
                  const nameSimilarity = calculateSimilarity(transaction.description, availableInvoices[i].client_name);
                  const score = 80 + (nameSimilarity * 12);
                  
                  bestMatch = {
                    transaction,
                    invoice: availableInvoices[i],
                    linkedInvoices: [availableInvoices[j], availableInvoices[k]],
                    status: 'high_confidence',
                    confidence: Math.round(score),
                    confidenceLevel: getConfidenceLevel(score),
                    reason: 'Combined Payment (3 Invoices)',
                    explanation: `Smart Match: This payment of ${transaction.amount} covers three invoices for "${availableInvoices[i].client_name}" (${availableInvoices[i].amount} + ${availableInvoices[j].amount} + ${availableInvoices[k].amount}).`,
                    category,
                    matchDetails: { amountDiff: 0, amountDiffPercent: 0, dateDiffDays: 0, nameSimilarity, matchType: 'smart' }
                  };
                  matchedInvoiceIds.add(availableInvoices[i].id!);
                  matchedInvoiceIds.add(availableInvoices[j].id!);
                  matchedInvoiceIds.add(availableInvoices[k].id!);
                  break;
                }
              }
              if (bestMatch) break;
            }
            if (bestMatch) break;
          }
        }
      }

      // 3.2 Split/Partial Payments (Multiple transactions, one invoice)
      if (!bestMatch) {
        const topNameMatch = fuzzyResults.find(r => (1 - (r.score || 0)) > 0.85);
        if (topNameMatch) {
          const inv = topNameMatch.item;
          const remainingBalance = invoiceBalances.get(inv.id!) || 0;
          
          if (remainingBalance > 0 && transaction.amount <= remainingBalance + 0.01) {
            const newBalance = remainingBalance - transaction.amount;
            invoiceBalances.set(inv.id!, newBalance);
            
            const isFullPayment = newBalance < 0.01;
            if (isFullPayment) {
              matchedInvoiceIds.add(inv.id!);
            }

            const nameSimilarity = (1 - (topNameMatch.score || 0));
            const baseScore = isFullPayment ? 85 : 75;
            const score = baseScore + (nameSimilarity * 10);

            bestMatch = {
              transaction,
              invoice: inv,
              status: isFullPayment ? 'high_confidence' : 'partial_match',
              confidence: Math.round(score),
              confidenceLevel: getConfidenceLevel(score),
              reason: isFullPayment ? 'Final Split Payment' : 'Partial Payment Detected',
              explanation: isFullPayment 
                ? `Smart Match: This is the final payment completing invoice for "${inv.client_name}".`
                : `Partial Match: This payment covers part of the invoice for "${inv.client_name}". Remaining balance: ${newBalance.toFixed(2)}.`,
              category,
              matchDetails: { amountDiff: 0, amountDiffPercent: 0, dateDiffDays: 0, nameSimilarity, matchType: 'smart' }
            };
          }
        }
      }

      // 3.3 Recurring Transactions (Pattern Detection)
      if (!bestMatch) {
        // Look for same amount and same description in previous results
        const previousMatches = results.filter(r => 
          r.transaction.amount === transaction.amount && 
          (r.transaction as CleanBankTransaction).coreName === transaction.coreName &&
          r.invoice
        );
        
        if (previousMatches.length > 0) {
          const templateInvoice = previousMatches[0].invoice! as CleanInvoice;
          // Find a new invoice for the same client that isn't matched
          const nextInvoice = cleanInvoices.find(inv => 
            !matchedInvoiceIds.has(inv.id!) && 
            inv.coreName === templateInvoice.coreName &&
            Math.abs(inv.amount - transaction.amount) < 0.01
          );
          
          if (nextInvoice) {
            const nameSimilarity = calculateSimilarity(transaction.description, nextInvoice.client_name);
            const score = 80 + (nameSimilarity * 10);
            
            bestMatch = {
              transaction,
              invoice: nextInvoice,
              status: 'high_confidence',
              confidence: Math.round(score),
              confidenceLevel: getConfidenceLevel(score),
              reason: 'Recurring Transaction Pattern',
              explanation: `Smart Match: Detected recurring payment pattern for "${nextInvoice.client_name}". Matches amount and description of previous transactions.`,
              category,
              matchDetails: { amountDiff: 0, amountDiffPercent: 0, dateDiffDays: 0, nameSimilarity, matchType: 'smart' }
            };
          }
        }
      }
    }

    // --- Final Result Construction & Error Reduction ---
    if (bestMatch) {
      // Duplicate Detection
      const isDuplicate = cleanBank.some(t => 
        t.id !== transaction.id && 
        t.amount === transaction.amount && 
        t.normDesc === transaction.normDesc &&
        t.date === transaction.date
      );

      if (isDuplicate) {
        bestMatch.status = 'duplicate_suspected';
        bestMatch.confidence = Math.min(bestMatch.confidence, 60);
        bestMatch.confidenceLevel = 'Low';
        bestMatch.explanation = `Duplicate Suspected: An identical transaction was found in the bank statement. This might be a double-entry or a retry. Needs manual verification.`;
      }

      if (bestMatch.status === 'high_confidence') {
        matchedInvoiceIds.add(bestMatch.invoice!.id!);
      }
      
      results.push(bestMatch);
    } else {
      // Mismatch Handling
      const fuzzyResults = fuse.search(transaction.description);
      const suggestions = fuzzyResults.slice(0, 3).map(r => r.item);

      results.push({
        transaction,
        status: 'missing_invoice',
        confidence: 0,
        confidenceLevel: 'Low',
        reason: 'No Match Found',
        explanation: 'Mismatch: No corresponding invoice found within tolerance levels. Please check for missing invoices or manual entries.',
        category,
        suggestedInvoices: suggestions.length > 0 ? suggestions : undefined
      });
    }
  }

  // Final Pass: Mark uncertain matches as "Needs Review"
  return results.map(res => {
    // Any non-high-confidence match below threshold needs review
    // Also, any partial match is inherently worth reviewing
    const needsReview = (res.status !== 'high_confidence' && res.status !== 'missing_invoice' && res.confidence < CONFIDENCE_THRESHOLD_REVIEW) ||
                        (res.status === 'partial_match');
    
    if (needsReview && res.status !== 'duplicate_suspected') {
      return {
        ...res,
        status: 'needs_review' as MatchStatus,
        explanation: `Review Required: ${res.explanation} This match requires manual verification due to ${res.status === 'partial_match' ? 'partial payment' : 'low confidence'}.`
      };
    }
    return res;
  });
}
