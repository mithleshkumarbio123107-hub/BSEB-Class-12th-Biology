import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getFirestore,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import type { AttemptResult } from '../types/quiz';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export const BOOTSTRAP_ADMIN_EMAIL = 'mithleshkumarbio123107@gmail.com';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

// Startup connection validation
async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
void testConnection();

export async function signInWithGoogle(): Promise<User> {
  const cred = await signInWithPopup(auth, googleProvider);
  return cred.user;
}

export async function signOutGoogle(): Promise<void> {
  await signOut(auth);
}

const ID_PATTERN = /^[a-zA-Z0-9_-]+$/;

function sanitizeBoundedString(val: string, min: number, max: number, fallback: string): string {
  const trimmed = (val || '').trim();
  if (trimmed.length < min) return fallback.slice(0, max);
  return trimmed.slice(0, max);
}

/**
 * Saves an immutable AttemptResult to Cloud Firestore (/results/{attemptId})
 * strictly conforming to firebase-blueprint.json schema boundaries.
 */
export async function saveResultToCloud(result: AttemptResult, user: User): Promise<boolean> {
  if (!user || !user.uid || !user.emailVerified) {
    throw new Error('Please sign in with a verified Google account to save results to cloud.');
  }
  if (!ID_PATTERN.test(result.attemptId) || result.attemptId.length < 4 || result.attemptId.length > 64) {
    throw new Error('Invalid Attempt ID format.');
  }

  const docPath = `results/${result.attemptId}`;
  const ref = doc(db, 'results', result.attemptId);

  try {
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      return false; // Already backed up (skip redundant write)
    }

    const totalQ = Math.max(1, Math.min(500, Math.round(result.totalQuestions)));
    const totalM = Math.max(1, Math.min(500, Math.round(result.totalMarks)));
    const payload = {
      attemptId: result.attemptId,
      ownerUid: user.uid,
      studentName: sanitizeBoundedString(result.studentName, 2, 100, 'Student'),
      instituteName: sanitizeBoundedString(result.instituteName, 2, 140, 'Institute'),
      className: sanitizeBoundedString(result.className, 2, 40, 'Class 12'),
      chapterId: ID_PATTERN.test(result.chapterId) ? result.chapterId.slice(0, 64) : 'bio12-ch01',
      chapterNumber: Math.max(1, Math.min(99, Math.round(result.chapterNumber))),
      chapterTitleEn: sanitizeBoundedString(result.chapterTitleEn, 2, 160, 'Chapter'),
      chapterTitleHi: sanitizeBoundedString(result.chapterTitleHi, 2, 200, 'अध्याय'),
      subjectNameEn: sanitizeBoundedString(result.subjectNameEn, 2, 60, 'Biology'),
      subjectNameHi: sanitizeBoundedString(result.subjectNameHi, 2, 80, 'जीव विज्ञान'),
      totalQuestions: totalQ,
      attemptedQuestions: Math.max(0, Math.min(totalQ, Math.round(result.attemptedQuestions))),
      correctAnswers: Math.max(0, Math.min(totalQ, Math.round(result.correctAnswers))),
      incorrectAnswers: Math.max(0, Math.min(totalQ, Math.round(result.incorrectAnswers))),
      unattemptedQuestions: Math.max(0, Math.min(totalQ, Math.round(result.unattemptedQuestions))),
      totalMarks: totalM,
      marksObtained: Math.max(0, Math.min(totalM, Math.round(result.marksObtained))),
      percentage: Math.max(0, Math.min(100, Number(result.percentage))),
      passingPercentage: Math.max(1, Math.min(100, Math.round(result.passingPercentage))),
      status: result.status === 'PASS' ? 'PASS' : 'FAIL',
      durationMinutes: Math.max(5, Math.min(300, Math.round(result.durationMinutes))),
      timeTakenSeconds: Math.max(0, Math.min(18000, Math.round(result.timeTakenSeconds))),
      startedAt: sanitizeBoundedString(result.startedAt, 10, 40, new Date().toISOString()),
      submittedAt: sanitizeBoundedString(result.submittedAt, 10, 40, new Date().toISOString()),
      createdAt: serverTimestamp(),
    };

    await setDoc(ref, payload);
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, docPath);
  }
}

/**
 * Fetches bounded cloud results from Firestore (Admin gets latest 100 across all attempts;
 * verified student gets their own latest 50 saved marksheets).
 */
export async function fetchCloudResults(user: User): Promise<AttemptResult[]> {
  if (!user || !user.uid || !user.emailVerified) return [];
  const isBootstrapAdmin = user.email === BOOTSTRAP_ADMIN_EMAIL;
  const colPath = 'results';

  try {
    const q = isBootstrapAdmin
      ? query(collection(db, colPath), orderBy('createdAt', 'desc'), limit(100))
      : query(
          collection(db, colPath),
          where('ownerUid', '==', user.uid),
          orderBy('createdAt', 'desc'),
          limit(50)
        );

    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        attemptId: String(data.attemptId),
        studentName: String(data.studentName),
        instituteName: String(data.instituteName),
        className: String(data.className),
        chapterId: String(data.chapterId),
        chapterNumber: Number(data.chapterNumber),
        chapterTitleEn: String(data.chapterTitleEn),
        chapterTitleHi: String(data.chapterTitleHi),
        subjectNameEn: String(data.subjectNameEn),
        subjectNameHi: String(data.subjectNameHi),
        totalQuestions: Number(data.totalQuestions),
        attemptedQuestions: Number(data.attemptedQuestions),
        correctAnswers: Number(data.correctAnswers),
        incorrectAnswers: Number(data.incorrectAnswers),
        unattemptedQuestions: Number(data.unattemptedQuestions),
        totalMarks: Number(data.totalMarks),
        marksObtained: Number(data.marksObtained),
        percentage: Number(data.percentage),
        passingPercentage: Number(data.passingPercentage),
        status: data.status === 'PASS' ? 'PASS' : 'FAIL',
        durationMinutes: Number(data.durationMinutes),
        timeTakenSeconds: Number(data.timeTakenSeconds),
        startedAt: String(data.startedAt),
        submittedAt: String(data.submittedAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, colPath);
  }
}
