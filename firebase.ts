import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, signInWithPopup, onAuthStateChanged, User as FirebaseUser } from 'firebase/auth';
import { 
  getFirestore, 
  collection, 
  doc, 
  setDoc, 
  getDoc, 
  getDocs, 
  query, 
  where, 
  orderBy, 
  Timestamp, 
  deleteDoc,
  serverTimestamp
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import { BankTransaction, Invoice, ReconciliationResult } from './reconciliation';

// Initialize Firebase SDK
const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const googleProvider = new GoogleAuthProvider();

// Auth Helpers
export const signInWithGoogle = async () => {
  try {
    return await signInWithPopup(auth, googleProvider);
  } catch (error: any) {
    if (error.code === 'auth/popup-closed-by-user') {
      // Silently handle or log if needed, but don't crash the app
      console.log('Sign-in popup was closed by the user.');
      return null;
    }
    throw error;
  }
};
export const signOut = () => auth.signOut();
export { onAuthStateChanged };

// Types
export interface ReconciliationSession {
  id: string;
  userId: string;
  month: string; // YYYY-MM
  bankData: BankTransaction[];
  invoiceData: Invoice[];
  results: ReconciliationResult[];
  createdAt: any;
  updatedAt: any;
  matchRate: number;
  atRiskAmount: number;
  needsReviewCount: number;
}

// Firestore Helpers
export const saveUser = async (user: FirebaseUser) => {
  const userRef = doc(db, 'users', user.uid);
  const userSnap = await getDoc(userRef);
  
  if (!userSnap.exists()) {
    await setDoc(userRef, {
      uid: user.uid,
      email: user.email,
      displayName: user.displayName,
      createdAt: serverTimestamp()
    });
  }
};

export const saveSession = async (userId: string, sessionData: Omit<ReconciliationSession, 'id' | 'userId' | 'createdAt' | 'updatedAt'>) => {
  const sessionId = `${sessionData.month}-${Date.now()}`;
  const sessionRef = doc(db, 'users', userId, 'sessions', sessionId);
  
  const session: ReconciliationSession = {
    ...sessionData,
    id: sessionId,
    userId,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  };
  
  await setDoc(sessionRef, session);
  return sessionId;
};

export const updateSession = async (userId: string, sessionId: string, sessionData: Partial<ReconciliationSession>) => {
  const sessionRef = doc(db, 'users', userId, 'sessions', sessionId);
  await setDoc(sessionRef, {
    ...sessionData,
    updatedAt: serverTimestamp()
  }, { merge: true });
};

export const getSessions = async (userId: string) => {
  const sessionsRef = collection(db, 'users', userId, 'sessions');
  const q = query(sessionsRef, orderBy('month', 'desc'), orderBy('createdAt', 'desc'));
  const querySnapshot = await getDocs(q);
  
  return querySnapshot.docs.map(doc => doc.data() as ReconciliationSession);
};

export const getSession = async (userId: string, sessionId: string) => {
  const sessionRef = doc(db, 'users', userId, 'sessions', sessionId);
  const sessionSnap = await getDoc(sessionRef);
  
  if (sessionSnap.exists()) {
    return sessionSnap.data() as ReconciliationSession;
  }
  return null;
};

export const deleteSession = async (userId: string, sessionId: string) => {
  const sessionRef = doc(db, 'users', userId, 'sessions', sessionId);
  await deleteDoc(sessionRef);
};

export interface MatchFeedback {
  transactionId: string;
  invoiceId: string;
  reason: string;
  userId: string;
  createdAt: any;
}

export const saveMatchFeedback = async (feedback: Omit<MatchFeedback, 'createdAt'>) => {
  const feedbackRef = doc(collection(db, 'matchFeedback'));
  await setDoc(feedbackRef, {
    ...feedback,
    createdAt: serverTimestamp()
  });
};
