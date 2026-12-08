import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAutoSummary,
  detectDiagnosticIssue,
  generateDiagnosticSet,
  reconcileDiagnosticQuestions,
} from '../src/client/lib/diagnostics.ts';

test('diagnostic engine detects English, Hindi, and Hinglish issues accurately', () => {
  const en = detectDiagnosticIssue('HP Printer paper jam on tray 2');
  assert.equal(en.type, 'Printer');
  assert.equal(en.issue, 'paper-jam');

  const hindi = detectDiagnosticIssue('प्रिंटर से प्रिंट नहीं निकल रहा');
  assert.equal(hindi.type, 'Printer');
  assert.equal(hindi.issue, 'not-printing');

  const hinglish = detectDiagnosticIssue('Office wi fi baar baar cut raha hai');
  assert.equal(hinglish.type, 'WI-FI');
  assert.equal(hinglish.issue, 'disconnecting');

  const laptopSlow = detectDiagnosticIssue('लैपटॉप बहुत धीमा चल रहा है');
  assert.equal(laptopSlow.type, 'Laptop');
  assert.equal(laptopSlow.issue, 'slow');
});

test('generateDiagnosticSet preserves custom questions and falls back to clarification prompts', () => {
  const first = generateDiagnosticSet('Unrecognized odd sound in hall', [
    { q: 'Which floor?', a: '2nd floor', custom: true },
  ]);
  assert.equal(first.type, '');
  assert.match(first.hint, /Could not confidently identify/);
  assert.equal(first.questions.some(q => q.q === 'Which floor?' && q.a === '2nd floor' && q.custom), true);

  const printer = reconcileDiagnosticQuestions(['Is the printer powered on?'], [
    { q: 'Is the printer powered on?', a: 'Yes green light', custom: false },
    { q: 'Serial number?', a: 'SN-44', custom: true },
  ]);
  assert.equal(printer.length, 2);
  assert.equal(printer[0]?.a, 'Yes green light');
  assert.equal(printer[1]?.custom, true);

  const summary = buildAutoSummary({
    problemDescription: 'Printer paper jam',
    equipmentType: 'Printer',
    questions: [{ q: 'Is paper loaded?', a: 'Yes A4' }],
  });
  assert.match(summary, /Printer paper jam/);
  assert.match(summary, /- Is paper loaded\?: Yes A4/);
});
