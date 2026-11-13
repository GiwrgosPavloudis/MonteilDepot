import { provision } from './helpers/auth.mjs';
for (const [label, code] of [['Διαχειριστής', '9999'], ['Μαρία', '1111'], ['Νίκος', '2222']]) {
  await provision(label, code);
  console.log(label, 'ok');
}
