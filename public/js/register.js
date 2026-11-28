const form = document.getElementById('register-form');
const message = document.getElementById('form-message');
const submitButton = form.querySelector('button[type="submit"]');

function showMessage(text, kind) {
  message.textContent = text;
  message.className = `alert alert-${kind}`;
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  submitButton.disabled = true;
  message.classList.add('d-none');
  const formData = new FormData(form);

  try {
    await api('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        name: formData.get('name'),
        email: formData.get('email'),
        password: formData.get('password')
      })
    });
    window.location.replace('/');
  } catch (error) {
    showMessage(error.message, 'danger');
    submitButton.disabled = false;
  }
});
