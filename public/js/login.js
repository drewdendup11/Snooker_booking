const form = document.getElementById('login-form');
const message = document.getElementById('form-message');
const submitButton = form.querySelector('button[type="submit"]');

function showMessage(text, kind) {
  message.textContent = text;
  message.className = `alert alert-${kind}`;
}

function goToDashboard(user) {
  window.location.replace(user.role === 'admin' ? '/admin.html' : '/');
}

api('/api/auth/me').then(({ user }) => {
  goToDashboard(user);
}).catch((error) => {
  if (error.status !== 401) showMessage(error.message, 'danger');
});

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  submitButton.disabled = true;
  message.classList.add('d-none');
  const formData = new FormData(form);

  try {
    const result = await api('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        email: formData.get('email'),
        password: formData.get('password')
      })
    });
    goToDashboard(result.user);
  } catch (error) {
    showMessage(error.message, 'danger');
    submitButton.disabled = false;
  }
});
