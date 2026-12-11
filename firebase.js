import { initializeApp } from "https://www.gstatic.com/firebasejs/13.1.0/firebase-app.js";
import {
  getAuth,
  signInWithEmailAndPassword,
  signOut
} from "https://www.gstatic.com/firebasejs/13.1.0/firebase-auth.js";
import {
  collection,
  getFirestore,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  onAuthStateChanged,
  setDoc
} from "https://www.gstatic.com/firebasejs/13.1.0/firebase-firestore.js";
import { firebaseConfig } from "./firebase-config.js";

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

const productsRef = collection(db, "products");
onAuthStateChanged(auth, async (user) => {
  if (!user) {
    currentAdmin = null;
    window.shieldAdminStateChanged?.(false, null);
    return;
  }
  try {
    const marker = await getDoc(doc(db, "admins", user.uid));
    if (marker.exists() && marker.data()?.role === "admin") {
      currentAdmin = user;
      window.shieldAdminStateChanged?.(true, user.email || "besho123");
    } else {
      currentAdmin = null;
      window.shieldAdminStateChanged?.(false, null);
    }
  } catch (error) {
    console.error("Could not restore admin session:", error);
    currentAdmin = null;
    window.shieldAdminStateChanged?.(false, null);
  }
});

let currentAdmin = null;
let cloudCatalogLoaded = false;

function productDocument(product) {
  const { id, ...fields } = product;
  return Object.fromEntries(
    Object.entries(fields).filter(([, value]) => value !== undefined)
  );
}

onSnapshot(productsRef, (snapshot) => {
  if (snapshot.empty && !cloudCatalogLoaded) return;
  cloudCatalogLoaded = true;
  const products = snapshot.docs.map((item) => ({ id: item.id, ...item.data() }));
  window.shieldApplyCloudProducts?.(products);
}, (error) => {
  console.error("Could not load the public product catalog:", error);
});

window.shieldAdminLogin = async (username, password) => {
  const normalizedUsername = String(username || "").trim().toLowerCase();
  if (!/^[a-z0-9._-]{3,30}$/.test(normalizedUsername)) {
    throw new Error("اسم المستخدم غير صحيح. استخدم besho123.");
  }
  if (!password) throw new Error("اكتب كلمة المرور.");

  // The username is mapped to the internal Firebase email; the email is never shown in the storefront.
  const internalEmail = `${normalizedUsername}@shield-bags-store.com`;
  let credential;
  try {
    credential = await signInWithEmailAndPassword(auth, internalEmail, password);
  } catch (error) {
    console.error("Firebase sign-in failed:", error);
    throw error;
  }

  try {
    const marker = await getDoc(doc(db, "admins", credential.user.uid));
    if (!marker.exists() || marker.data()?.role !== "admin") {
      await signOut(auth);
      throw new Error("تم قبول كلمة المرور، لكن حسابك غير مسجل كأدمن في admins باستخدام UID الصحيح.");
    }
  } catch (error) {
    if (auth.currentUser) await signOut(auth).catch(() => {});
    console.error("Admin permission check failed:", error);
    throw error;
  }

  // Do not upload the entire starter catalog during sign-in. That made login wait
  // on many Firestore writes and could leave the button stuck on a saving message.
  currentAdmin = credential.user;
  window.shieldAdminStateChanged?.(true, credential.user.email || normalizedUsername);
  return credential.user;
};

window.shieldAdminLogout = async () => {
  currentAdmin = null;
  await signOut(auth);
  window.shieldAdminStateChanged?.(false, null);
};

window.shieldSaveProduct = async (product) => {
  if (!currentAdmin) throw new Error("سجّل دخول الأدمن أولًا.");
  await setDoc(doc(db, "products", product.id), productDocument(product));
};

window.shieldDeleteProduct = async (id) => {
  if (!currentAdmin) throw new Error("سجّل دخول الأدمن أولًا.");
  await deleteDoc(doc(db, "products", id));
};
