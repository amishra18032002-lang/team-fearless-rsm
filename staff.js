// Team sign in: a shared team passcode, checked by the Apps Script backend (never stored in this site).
import { scriptUrl } from "./firebase-config.js";

const KEY = "nm_team_passcode";
const store = {
  get() { try { return sessionStorage.getItem(KEY) || ""; } catch (e) { return ""; } },
  set(v) { try { sessionStorage.setItem(KEY, v); } catch (e) { /* ignore */ } },
  del() { try { sessionStorage.removeItem(KEY); } catch (e) { /* ignore */ } }
};

export const hasPin = () => store.get() !== "";
export const setPin = (v) => store.set(v);
export const clearPin = () => store.del();

export async function staffCall(action, params = {}) {
  if (scriptUrl.startsWith("PASTE")) {
    throw new Error("Team sign in is not set up yet: add the Web app URL to firebase-config.js.");
  }
  const q = new URLSearchParams({ action, pin: store.get(), ...params });
  const res = await fetch(scriptUrl + "?" + q.toString(), { redirect: "follow" });
  const data = await res.json();
  if (!data.ok) throw new Error(data.error || "Request failed.");
  return data;
}
