const $ = (id) => document.getElementById(id);
const post = (url, data) => fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) });
const errMsg = async (r, d) => { try { return (await r.json()).error || d; } catch { return d; } };
function show(mode) {
  const setup = mode === true || mode === 'setup';
  const reset = mode === 'reset';
  $('sw').hidden = !setup;
  $('fw').hidden = setup || reset;
  $('rw').hidden = !reset;
}
fetch('/api/auth-state', { cache: 'no-store' }).then((r) => r.json()).then((a) => show(!!a.setup_required)).catch(() => show(false));
$('f').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const r = await post('/api/login', { email: $('em').value, password: $('pw').value });
  if (r.ok) { location.href = '/'; return; }
  if (r.status === 409) { show(true); return; }
  $('e').textContent = await errMsg(r, 'Sign-in failed');
});
$('s').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  if ($('spw').value.length < 12) { $('se').textContent = 'Password must be at least 12 characters'; return; }
  if ($('spw').value !== $('scf').value) { $('se').textContent = 'Passwords do not match'; return; }
  const r = await post('/api/setup-password', { email: $('sem').value, password: $('spw').value, confirm: $('scf').value });
  if (r.ok) { location.href = '/'; return; }
  if (r.status === 409) { show(false); $('e').textContent = 'A password is already set. Please sign in.'; return; }
  $('se').textContent = await errMsg(r, 'Could not create password');
});
$('forgot').addEventListener('click', () => { $('re').textContent = ''; show('reset'); });
$('back').addEventListener('click', () => { $('e').textContent = ''; show(false); });
$('r').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  if ($('rpw').value.length < 12) { $('re').textContent = 'Passcode must be at least 12 characters'; return; }
  if ($('rpw').value !== $('rcf').value) { $('re').textContent = 'Passcodes do not match'; return; }
  const r = await post('/api/reset-password', { email: $('rem').value, password: $('rpw').value, confirm: $('rcf').value });
  if (r.ok) { location.href = '/'; return; }
  if (r.status === 409) { show(true); $('se').textContent = 'No passcode is set yet. Create one.'; return; }
  $('re').textContent = await errMsg(r, 'Could not reset passcode');
});
