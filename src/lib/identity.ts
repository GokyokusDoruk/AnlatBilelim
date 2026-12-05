/**
 * Login yok: tarayıcıya özel rastgele bir oyuncu kimliği ve son kullanılan isim
 * localStorage ve sekme başına sessionStorage kullanır. Sayfa yenilenince aynı kimlikle odaya geri dönülür.
 */
const ID_KEY = 'tabu.playerId';
const NAME_KEY = 'tabu.name';

function storage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null; // gizli mod vb.
  }
}

let memoryId: string | null = null;

function session(): Storage | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

/** Kimliği bu sekme açık kaldığı sürece Web Locks ile tutar; başka sekme aynı kimliği kullanamaz. */
function claim(id: string): Promise<boolean> {
  const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined;
  if (!locks) return Promise.resolve(true);
  return new Promise((resolve) => {
    locks
      .request(`tabu-player-${id}`, { ifAvailable: true }, (lock) => {
        resolve(lock !== null);
        return lock ? new Promise<void>(() => {}) : undefined; // sekme kapanana kadar tut
      })
      .catch(() => resolve(true));
  });
}

/**
 * Uygulama açılırken bir kez çağrılır. Her sekme kendi kimliğini sessionStorage'da tutar (yenileme aynı
 * kimliği korur). Yeni sekme, başka bir sekmenin kullanmadığı son kimliği devralır; kullanılıyorsa
 * (aynı tarayıcıda ikinci sekme / gizli sekme) yeni bir kimlik alır. Böylece bir tarayıcıda birden çok
 * oyuncu test edilebilir, sekmeyi kapatıp açan oyuncu ise kaldığı yere döner.
 */
export async function initIdentity(): Promise<void> {
  const sess = session();
  const own = sess?.getItem(ID_KEY) ?? null;
  if (own) {
    memoryId = own;
    await claim(own);
    return;
  }
  const saved = storage()?.getItem(ID_KEY) ?? null;
  if (saved && (await claim(saved))) {
    memoryId = saved;
  } else {
    memoryId = crypto.randomUUID();
    await claim(memoryId);
    if (!saved) storage()?.setItem(ID_KEY, memoryId);
  }
  sess?.setItem(ID_KEY, memoryId);
}

export function getPlayerId(): string {
  if (memoryId) return memoryId;
  const id = session()?.getItem(ID_KEY) ?? storage()?.getItem(ID_KEY) ?? crypto.randomUUID();
  memoryId = id;
  return id;
}

export function getSavedName(): string {
  return storage()?.getItem(NAME_KEY) ?? '';
}

export function saveName(name: string): void {
  storage()?.setItem(NAME_KEY, name);
}
