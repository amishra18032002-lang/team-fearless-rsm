// NoiseMap | Team Fearless - site configuration.
// The Firebase values are public by design; Firestore rules protect the data.
export const firebaseConfig = {
  apiKey: "AIzaSyAYkxuRAhFFYcagizXguxn4thh9SvC2eQA",
  authDomain: "noisemap-6403e.firebaseapp.com",
  projectId: "noisemap-6403e",
  storageBucket: "noisemap-6403e.firebasestorage.app",
  messagingSenderId: "912837047053",
  appId: "1:912837047053:web:f6ed1564a346effdb77644"
};

// Paste the Apps Script Web app URL (ends in /exec). Used only for Team sign in features:
// Staffroom Alerts and Action Tracker.
export const scriptUrl = "https://script.google.com/macros/s/AKfycbx3n6GDuXo5jTBhQjKk28qgBO8D2C_bR9wlgfOX6RNxXLQSig0D-aELExWLMArFYmoP/exec";

// Rooms shown on the floorplan. "id" must match LOCATION_ID in the sketch (LOC-01 is your node).
// Rename these to your real rooms and add more as you add sensors.
export const rooms = [
  { id: "LOC-01", name: "Classroom 1" },
  { id: "LOC-02", name: "Classroom 2" },
  { id: "LOC-03", name: "Staffroom" },
  { id: "LOC-04", name: "Corridor" }
];
