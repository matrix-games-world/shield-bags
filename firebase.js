import { initializeApp } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js";
import {
  getAuth,
  signInWithEmailAndPassword,
  signOut,
  setPersistence,
  browserLocalPersistence,
  onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";
import { getStorage, ref as storageRef, uploadBytes, getDownloadURL } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-storage.js";
import {
  collection,
  getFirestore,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  setDoc
} from "https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js";

// Keep the web configuration in this file so the module has no relative-import
// dependency that can prevent the login functions from being registered.
const firebaseConfig = {
  apiKey: "AIzaSyBhmPds_xH8RQe4NWSdnp0orvra0_hZFdI",
  authDomain: "shield-bags-store.firebaseapp.com",
  projectId: "shield-bags-store",
  storageBucket: "shield-bags-store.firebasestorage.app",
  messagingSenderId: "314038519616",
  appId: "1:314038519616:web:f998acf82ffaf1ee095ca5",
  measurementId: "G-ZPFN86MPQ9"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const storage = getStorage(app);
const productsRef = collection(db, "products");
let currentAdmin = null;
let cloudCatalogLoaded = false;

function notifyAdminState(user) {
  window.shieldAdminStateChanged?.(!!user, user?.email || (user ? "besho123" : null));
}

function productDocument(product) {
  const { id, ...fields } = product;
  return Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined));
}

// Explicitly keep the login session on this browser/device after refresh.
const persistenceReady = setPersistence(auth, browserLocalPersistence);

window.shieldAdminLogin = async (username, password) => {
  await persistenceReady;
  const normalizedUsername = String(username || "").trim().toLowerCase();
  if (!/^[a-z0-9._-]{3,30}$/.test(normalizedUsername)) {
    throw new Error("اسم المستخدم غير صحيح. اكتب besho123.");
  }
  if (!password) throw new Error("اكتب كلمة المرور.");

  const internalEmail = normalizedUsername + "@shield-bags-store.com";
  const credential = await signInWithEmailAndPassword(auth, internalEmail, password);
  try {
    const marker = await getDoc(doc(db, "admins", credential.user.uid));
    if (!marker.exists() || marker.data()?.role !== "admin") {
      await signOut(auth);
      throw new Error("تم التحقق من كلمة المرور، لكن مستند admins لا يحتوي role: admin لنفس UID.");
    }
  } catch (error) {
    if (auth.currentUser) await signOut(auth).catch(() => {});
    throw error;
  }
  currentAdmin = credential.user;
  notifyAdminState(currentAdmin);
  return credential.user;
};

window.shieldAdminLogout = async () => {
  await signOut(auth);
  currentAdmin = null;
  notifyAdminState(null);
};

window.shieldUploadProductImage = async (file) => {
  if (!currentAdmin) throw new Error("سجّل دخول الأدمن أولًا.");
  const safeName = String(file.name || "bag-image").replace(/[^a-zA-Z0-9._-]/g, "_");
  const target = storageRef(storage, "products/" + Date.now() + "-" + safeName);
  await uploadBytes(target, file, { contentType: file.type || "image/jpeg" });
  return await getDownloadURL(target);
};

window.shieldSaveProduct = async (product) => {
  if (!currentAdmin) throw new Error("سجّل دخول الأدمن أولًا.");
  await setDoc(doc(db, "products", product.id), productDocument(product));
};

window.shieldDeleteProduct = async (id) => {
  if (!currentAdmin) throw new Error("سجّل دخول الأدمن أولًا.");
  await deleteDoc(doc(db, "products", id));
};

onAuthStateChanged(auth, async (user) => {
  if (!user) {
    currentAdmin = null;
    notifyAdminState(null);
    return;
  }
  try {
    const marker = await getDoc(doc(db, "admins", user.uid));
    currentAdmin = marker.exists() && marker.data()?.role === "admin" ? user : null;
    if (!currentAdmin) await signOut(auth).catch(() => {});
    notifyAdminState(currentAdmin);
  } catch (error) {
    console.error("Admin session restore failed:", error);
    currentAdmin = null;
    notifyAdminState(null);
  }
});

onSnapshot(productsRef, (snapshot) => {
  if (snapshot.empty && !cloudCatalogLoaded) return;
  cloudCatalogLoaded = true;
  const products = snapshot.docs.map((item) => ({ id: item.id, ...item.data() }));
  window.shieldApplyCloudProducts?.(products);
}, (error) => {
  console.error("Public products could not be loaded from Firestore:", error);
});
