export type DiagnosticItem = {
  n: number;
  q: string;
  a: string;
  custom?: boolean;
  choice?: string;
  equipment_type?: string;
  kind?: string;
  reported_problem?: string;
};

export const DIAGNOSTIC_TEMPLATES: Record<string, string[]> = {
  Printer: [
    'What is the printer make and model?',
    'What is shown on the printer display or error light?',
    'Is the printer connected and online?',
    'Is the issue printing, scanning, paper feed, or print quality?',
  ],
  Camera: [
    'Which camera/location is affected?',
    'Is there power or an indicator light on the camera?',
    'Is the camera offline, blank, unclear, or recording incorrectly?',
    'Are other cameras working normally?',
  ],
  Server: [
    'What server/service is affected?',
    'What error message or alert is displayed?',
    'Are all users affected or only some users?',
    'Was there a restart, power issue, or recent change?',
  ],
  Internet: [
    'Which location or users are affected?',
    'Are router/modem lights normal?',
    'Is the issue no connection, slow speed, or intermittent connection?',
    'Have you restarted the router/modem?',
  ],
  'IFP Panel': [
    'What is the IFP panel make/model and room?',
    'Does the panel power on?',
    'Is the problem display, touch, sound, input, or network?',
    'What message or symptom is visible?',
  ],
  Desktop: [
    'Which desktop/user is affected?',
    'Does the desktop power on and reach the login screen?',
    'What error or symptom is displayed?',
    'What troubleshooting has already been tried?',
  ],
  'Mouse/Keyboard': [
    'Is the mouse, keyboard, or both affected?',
    'Is it wired or wireless?',
    'Are batteries/cable/USB port checked?',
    'Does it work on another computer?',
  ],
  Switch: [
    'Which switch and ports are affected?',
    'Are power and link lights present?',
    'How many devices/users are affected?',
    'Was there a power change or cable change?',
  ],
  Laptop: [
    'Which laptop/user is affected?',
    'Does it power on and charge?',
    'What error or symptom is displayed?',
    'Is the issue hardware, software, network, or performance?',
  ],
  CPU: [
    'Which CPU/system is affected?',
    'Does it power on and show display?',
    'Are there beep codes, lights, or an error message?',
    'What was happening before the problem started?',
  ],
  'WI-FI': [
    'Which area/users are affected by Wi-Fi?',
    'Can the Wi-Fi network name be seen?',
    'Does it fail to connect, disconnect, or have slow speed?',
    'Do wired internet connections work?',
  ],
  Monitor: [
    'Is the monitor powered on?',
    'Is the video cable securely connected at both ends?',
    'Is the correct input/source selected?',
    'Does the monitor show a message such as “No signal”?',
  ],
};

export const DIAGNOSTIC_ISSUE_QUESTIONS: Record<string, string[]> = {
  'Printer|not-printing': [
    'Is the printer powered on?',
    'Is there any paper jam?',
    'Is the ink or toner cartridge empty?',
    'Is the printer connected to the computer?',
    'Is any error message displayed?',
    'When did the problem first occur?',
  ],
  'Printer|paper-jam': [
    'Is any paper visibly jammed in the printer?',
    'Does the jam occur in the same tray or area each time?',
    'Is the paper loaded correctly and within the tray guides?',
    'Are any torn paper pieces left inside?',
    'Is an error light or message displayed?',
    'When did the problem first occur?',
  ],
  'Laptop|slow': [
    'When did the laptop start running slowly?',
    'Is the whole laptop slow or only a specific application?',
    'Does the slowdown happen after startup or all the time?',
    'Is there enough free storage space?',
    'Did this start after a recent update or software change?',
    'Have you restarted the laptop recently?',
  ],
  'Desktop|not-powering-on': [
    'Is the computer power cable firmly connected?',
    'Is the power outlet or power strip working?',
    'Do any power lights or fans turn on?',
    'Are there any beeps or warning lights?',
    'Is the monitor powered on and connected?',
    'When did the problem first occur?',
  ],
  'WI-FI|disconnecting': [
    'Which devices or locations are affected?',
    'How often does the Wi-Fi disconnect?',
    'Does it reconnect by itself?',
    'Are other devices on the same Wi-Fi affected?',
    'Are the router or access-point lights showing an error?',
    'When did the disconnections begin?',
  ],
  'Monitor|no-display': [
    'Is the monitor powered on and is its power light lit?',
    'Is the video cable securely connected at both ends?',
    'Is the correct input/source selected?',
    'Does the monitor show “No signal” or stay completely blank?',
    'Does the computer work with another monitor?',
    'When did the display problem first occur?',
  ],
  'Mouse/Keyboard|keyboard-keys': [
    'Which keys are not working?',
    'Are the affected keys intermittent or completely unresponsive?',
    'Is the keyboard wired or wireless?',
    'Have you checked the cable, USB connection, or batteries?',
    'Does the keyboard work on another computer?',
    'Did anything spill on or get pressed into the keyboard?',
  ],
  'Desktop|display': [
    'Is the computer powered on?',
    'Is the monitor powered on and set to the correct input?',
    'Is the display cable securely connected?',
    'Does the computer show any lights, beeps, or error messages?',
    'Does another monitor or cable work?',
    'When did the display problem first occur?',
  ],
};

export const DIAGNOSTIC_CLARIFICATION_QUESTIONS: string[] = [
  'Which device or equipment is affected?',
  'What exactly happens when you try to use it?',
  'When did the problem first start?',
  'Is there an error message, warning light, or unusual sound?',
];

export const DIAGNOSTIC_EQUIPMENT_TERMS: Record<string, string[]> = {
  Printer: ['printer', 'print', 'printing', 'प्रिंटर', 'प्रिंट', 'प्रिंटिंग'],
  Camera: ['camera', 'webcam', 'सीसीटीवी', 'कैमरा'],
  Server: ['server', 'सर्वर'],
  Internet: ['internet', 'नेटवर्क', 'इंटरनेट'],
  'IFP Panel': ['ifp', 'interactive panel', 'smart board', 'इंटरैक्टिव पैनल', 'स्मार्ट बोर्ड'],
  Desktop: ['desktop', 'computer', 'pc', 'system', 'कंप्यूटर', 'कम्प्यूटर', 'डेस्कटॉप', 'पीसी', 'सिस्टम'],
  Monitor: ['monitor', 'screen', 'display', 'मॉनिटर', 'स्क्रीन', 'डिस्प्ले'],
  'Mouse/Keyboard': ['keyboard', 'key board', 'mouse', 'कीबोर्ड', 'कुंजीपटल', 'माउस'],
  Switch: ['switch', 'स्विच'],
  Laptop: ['laptop', 'lap top', 'notebook', 'लैपटॉप', 'लैप टॉप'],
  CPU: ['cpu', 'सीपीयू'],
  'WI-FI': ['wi fi', 'wifi', 'wireless', 'वाई फाई', 'वाईफाई', 'वाइफाइ'],
};

export const DIAGNOSTIC_ISSUE_TERMS: Record<string, string[]> = {
  'not-printing': [
    'not printing', 'no print', 'print nahi', 'print nhi', 'print nai', 'print nahi nikal', 'print nahin',
    'छाप नहीं', 'प्रिंट नहीं निकल', 'प्रिंट नहीं आ', 'प्रिंट नहीं हो',
  ],
  'paper-jam': [
    'paper jam', 'paper stuck', 'paper fas', 'paper fass', 'paper phas', 'paper atak',
    'कागज फंस', 'कागज अटक', 'पेपर फंस', 'पेपर अटक', 'पेपर जाम',
  ],
  slow: ['slow', 'sluggish', 'hang', 'hanging', 'lag', 'bahut dheere', 'bahut slow', 'धीमा', 'धीमी', 'धीरे चल', 'बहुत स्लो'],
  'not-powering-on': [
    'not turning on', 'not powering on', 'wont turn on', 'not start', 'not boot',
    'on nahi', 'on nhi', 'on nai', 'chalu nahi', 'chaloo nahi', 'चालू नहीं', 'शुरू नहीं',
  ],
  disconnecting: [
    'disconnect', 'disconnecting', 'baar baar', 'bar bar', 'cut raha', 'cut ho', 'drop ho', 'disconnected',
    'बार बार', 'बार-बार', 'डिस्कनेक्ट', 'कट रहा', 'कनेक्शन टूट',
  ],
  'no-display': [
    'no display', 'blank screen', 'screen blank', 'display nahi', 'display nhi', 'screen nahi', 'screen nhi',
    'दिख नहीं', 'डिस्प्ले नहीं', 'स्क्रीन नहीं', 'ब्लैंक स्क्रीन',
  ],
  'keyboard-keys': [
    'keys not working', 'key not working', 'keys kaam nahi', 'key kaam nahi', 'button kaam nahi', 'keys nahi chal', 'keys kaam nhi',
    'कुंजी काम नहीं', 'की काम नहीं', 'कीज़ काम नहीं', 'बटन काम नहीं',
  ],
};

export function normalizeDiagnosticText(text: string): string {
  return String(text || '')
    .normalize('NFKC')
    .toLocaleLowerCase()
    .replace(/[.,!?;:()[\]{}"'`]/g, ' ')
    .replace(/-/g, ' ')
    .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function diagnosticContains(text: string, term: string): boolean {
  const normalizedTerm = normalizeDiagnosticText(term);
  if (!normalizedTerm) return false;
  return ` ${text} `.includes(` ${normalizedTerm} `);
}

export function detectDiagnosticIssue(description: string): { type: string; issue: string; normalized: string } {
  const text = normalizeDiagnosticText(description);
  const matches: Array<{ type: string; score: number }> = [];

  for (const type of Object.keys(DIAGNOSTIC_EQUIPMENT_TERMS)) {
    const terms = DIAGNOSTIC_EQUIPMENT_TERMS[type];
    const found = terms.filter(term => diagnosticContains(text, term));
    if (found.length) {
      matches.push({
        type,
        score: Math.max(...found.map(term => normalizeDiagnosticText(term).length)),
      });
    }
  }

  matches.sort((a, b) => b.score - a.score);
  let type = matches.length ? matches[0].type : '';
  const matchedTypes = matches.filter(match => match.score === matches[0]?.score);
  if (matchedTypes.length > 1) {
    const tiedTypes = matchedTypes.map(match => match.type);
    if (tiedTypes.includes('WI-FI') && tiedTypes.includes('Internet')) type = 'WI-FI';
    else if (tiedTypes.includes('CPU') && tiedTypes.includes('Desktop')) type = 'CPU';
    else if (tiedTypes.includes('Mouse/Keyboard') && tiedTypes.includes('Monitor')) type = 'Mouse/Keyboard';
    else type = '';
  }

  if (type === 'Internet' && DIAGNOSTIC_EQUIPMENT_TERMS['WI-FI'].some(term => diagnosticContains(text, term))) type = 'WI-FI';
  if (type === 'Desktop' && DIAGNOSTIC_EQUIPMENT_TERMS.CPU.some(term => diagnosticContains(text, term))) type = 'CPU';
  if (type === 'Monitor' && DIAGNOSTIC_EQUIPMENT_TERMS['Mouse/Keyboard'].some(term => diagnosticContains(text, term))) type = 'Mouse/Keyboard';

  const issueScores: Record<string, number> = {};
  for (const issue of Object.keys(DIAGNOSTIC_ISSUE_TERMS)) {
    issueScores[issue] = DIAGNOSTIC_ISSUE_TERMS[issue].filter(term => diagnosticContains(text, term)).length;
  }
  const rankedIssues = Object.keys(issueScores)
    .filter(issue => issueScores[issue] > 0)
    .sort((a, b) => issueScores[b] - issueScores[a]);
  let issue =
    rankedIssues.length && (!rankedIssues[1] || issueScores[rankedIssues[0]] > issueScores[rankedIssues[1]])
      ? rankedIssues[0]
      : '';

  if (!issue && /(?:^| )(?:not|no|nahi|nahin|nhi)(?: |$)/.test(text)) {
    if (type === 'Printer') issue = 'not-printing';
    else if (type === 'Desktop' || type === 'CPU' || type === 'Laptop') issue = 'not-powering-on';
  }

  const confidence = Boolean(type) && (matches.length === 1 || matches[0].score >= 6);
  return { type: confidence ? type : '', issue, normalized: text };
}

export function diagnosticQuestionsFor(type: string, issue: string): string[] {
  const specific = DIAGNOSTIC_ISSUE_QUESTIONS[`${type}|${issue}`];
  if (specific) return [...specific];
  return [...(DIAGNOSTIC_TEMPLATES[type] ?? [])];
}

export function reconcileDiagnosticQuestions(
  questions: string[],
  previous: Array<{ q: string; a: string; custom?: boolean }>,
): Array<{ q: string; a: string; custom: boolean }> {
  const oldByQuestion = new Map<string, { q: string; a: string; custom?: boolean }>();
  for (const item of previous) {
    const key = normalizeDiagnosticText(item.q);
    if (key && !oldByQuestion.has(key)) oldByQuestion.set(key, item);
  }
  const result: Array<{ q: string; a: string; custom: boolean }> = [];
  const seen = new Set<string>();
  const combined = [...questions, ...previous.filter(item => item.custom).map(item => item.q)];
  for (const rawQ of combined) {
    const q = String(rawQ || '').trim();
    const key = normalizeDiagnosticText(q);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    const old = oldByQuestion.get(key);
    result.push({ q, a: old ? old.a : '', custom: Boolean(old?.custom) });
  }
  return result;
}

export function generateDiagnosticSet(
  description: string,
  previous: Array<{ q: string; a: string; custom?: boolean }>,
): {
  type: string;
  issue: string;
  hint: string;
  questions: Array<{ q: string; a: string; custom: boolean }>;
} {
  const trimmed = description.trim();
  if (!trimmed) {
    return {
      type: '',
      issue: '',
      hint: 'Describe the problem before generating questions.',
      questions: previous.map(p => ({ q: p.q, a: p.a, custom: Boolean(p.custom) })),
    };
  }
  const detection = detectDiagnosticIssue(trimmed);
  if (detection.type) {
    let qs = diagnosticQuestionsFor(detection.type, detection.issue);
    if (!detection.issue && qs.length) {
      qs = [...qs, 'What happens when you try to use the equipment?', 'When did this problem first start?'];
    }
    return {
      type: detection.type,
      issue: detection.issue,
      hint: `Detected ${detection.type}${detection.issue ? ' issue. Review the questions below.' : '; please clarify the symptoms below.'}`,
      questions: reconcileDiagnosticQuestions(qs, previous),
    };
  }
  return {
    type: '',
    issue: '',
    hint: 'Could not confidently identify the equipment. Please answer these clarification questions or select equipment manually.',
    questions: reconcileDiagnosticQuestions(DIAGNOSTIC_CLARIFICATION_QUESTIONS, previous),
  };
}

export function buildAutoSummary(input: {
  problemDescription: string;
  equipmentType: string;
  questions: Array<{ q: string; a: string }>;
}): string {
  const lines: string[] = [];
  if (input.problemDescription.trim()) {
    lines.push(input.problemDescription.trim());
  } else if (input.equipmentType.trim()) {
    lines.push(`${input.equipmentType.trim()} issue reported`);
  }
  const answered = input.questions.filter(q => q.q.trim() && q.a.trim());
  for (const item of answered) {
    lines.push(`- ${item.q.trim()}: ${item.a.trim()}`);
  }
  return lines.join('\n');
}
