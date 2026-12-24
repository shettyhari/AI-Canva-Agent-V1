// Safe to import in the browser: what "Connect Google" can ask access to.
export const GOOGLE_SERVICES: Record<string, { label: string; scope: string; brand: string }> = {
  gmail_read: { label: "Gmail: read emails", scope: "https://www.googleapis.com/auth/gmail.readonly", brand: "gmail" },
  gmail_send: { label: "Gmail: send emails", scope: "https://www.googleapis.com/auth/gmail.send", brand: "gmail" },
  sheets: { label: "Google Sheets", scope: "https://www.googleapis.com/auth/spreadsheets", brand: "googlesheets" },
  calendar: { label: "Google Calendar events", scope: "https://www.googleapis.com/auth/calendar.events", brand: "googlecalendar" },
  drive: { label: "Google Drive (files it creates)", scope: "https://www.googleapis.com/auth/drive.file", brand: "googledrive" },
};

/** Which services a stored connection can use, from its granted scopes. */
export const grantedServices = (scopes: string) =>
  Object.entries(GOOGLE_SERVICES).filter(([, s]) => scopes.includes(s.scope.replace("https://www.googleapis.com/auth/", ""))).map(([k]) => k);
