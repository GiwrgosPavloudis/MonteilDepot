import { provision } from './provision.mjs';
for (const [label, code] of [['Διαχειριστής', '9999'], ['Μαρία', '1111'], ['Νίκος', '2222']]) {
  const r = await provision(label, code);
  console.log(label, r.error ? r.error.message : 'ok');
}
