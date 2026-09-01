(function () {
  const $ = (id) => document.getElementById(id);
  let mode = 'signin'; // 'signin' | 'create'

  function setMode(next) {
    mode = next;
    $('tabSignIn').classList.toggle('active', mode === 'signin');
    $('tabCreate').classList.toggle('active', mode === 'create');
    $('submitBtn').textContent = mode === 'signin' ? 'Sign In' : 'Create Account';
    $('status').textContent = '';
  }
  $('tabSignIn').addEventListener('click', () => setMode('signin'));
  $('tabCreate').addEventListener('click', () => setMode('create'));

  async function submit() {
    const email = $('emailInput').value.trim();
    const password = $('passwordInput').value;
    const status = $('status');
    const btn = $('submitBtn');
    if (!email || !password) return;

    btn.disabled = true;
    status.className = 'status';
    status.textContent = mode === 'signin' ? 'Signing in…' : 'Creating account…';
    try {
      if (mode === 'signin') await window.relay.login(email, password);
      else await window.relay.register(email, password);
      status.textContent = 'Connected — loading the studio…';
    } catch (err) {
      status.className = 'status error';
      status.textContent = err.message || 'Something went wrong.';
      btn.disabled = false;
    }
  }

  $('submitBtn').addEventListener('click', submit);
  $('passwordInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); });

  $('skipBtn').addEventListener('click', () => window.relay.skipLogin());
})();
