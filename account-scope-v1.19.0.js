/** Guest names preserve existing local data; accounts get separate browser stores. */
export function accountStorageKey(key, userId = null) {
  if (typeof key !== 'string' || !key) throw new Error('A storage name is required.');
  if (userId === null) return key;
  if (typeof userId !== 'string' || !/^[a-f0-9]{32}$/.test(userId)) throw new Error('A verified account identity is required for local storage.');
  return `${key}:account:${userId}`;
}
export function accountStorageAdapter(storage, userId = null) {
  return {getItem:key=>storage.getItem(accountStorageKey(key,userId)),setItem:(key,value)=>storage.setItem(accountStorageKey(key,userId),value),removeItem:key=>storage.removeItem(accountStorageKey(key,userId))};
}
