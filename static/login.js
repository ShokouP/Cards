/* CardForge SDD — Login Page Logic */

document.addEventListener('DOMContentLoaded', () => {
  // Check if already logged in
  checkAuth().then(user => { if (user) window.location.href = '/'; });

  document.getElementById('btn-login').addEventListener('click', onLogin);
  document.getElementById('password').addEventListener('keydown', e => {
    if (e.key === 'Enter') onLogin();
  });
});

async function onLogin() {
  const username = document.getElementById('username').value.trim();
  const password = document.getElementById('password').value;
  const errorEl = document.getElementById('error');

  if (!username || !password) {
    errorEl.textContent = '请输入用户名和密码';
    return;
  }

  try {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password }),
    });
    const data = await res.json();
    if (!res.ok) {
      errorEl.textContent = data.detail || '登录失败';
      return;
    }
    // Store token in localStorage
    localStorage.setItem('cf_token', data.token);
    localStorage.setItem('cf_user', JSON.stringify({ id: data.id, username: data.username, role: data.role, displayName: data.displayName }));
    window.location.href = '/';
  } catch (err) {
    errorEl.textContent = '网络错误: ' + err.message;
  }
}

async function checkAuth() {
  const token = localStorage.getItem('cf_token');
  if (!token) return null;
  try {
    const res = await fetch('/api/auth/me', {
      headers: { 'Authorization': `Bearer ${token}` },
    });
    if (!res.ok) { localStorage.removeItem('cf_token'); return null; }
    return await res.json();
  } catch {
    return null;
  }
}
