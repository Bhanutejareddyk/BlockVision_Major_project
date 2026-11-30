// BlockVision Extension Popup Client
const API_BASE = 'https://blockvision-nu.vercel.app';

document.getElementById('verifyBtn').addEventListener('click', async () => {
  const hashInput = document.getElementById('hashInput').value.trim();
  const resultBox = document.getElementById('resultBox');
  const resultTitle = document.getElementById('resultTitle');
  const resultDetails = document.getElementById('resultDetails');

  if (!hashInput || hashInput.length < 16) {
    alert('Please enter a valid image hash');
    return;
  }

  resultBox.className = 'result';
  resultBox.style.display = 'none';

  try {
    const res = await fetch(`${API_BASE}/api/v1/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ hash: hashInput })
    });
    const data = await res.json();

    if (data.success && data.authentic) {
      resultBox.className = 'result verified';
      resultTitle.textContent = 'âœ“ Verified Authentic On-Chain';
      resultDetails.innerHTML = `
        <strong>Owner:</strong> ${data.owner.substring(0, 12)}...<br>
        <strong>Network:</strong> ${data.blockchain?.network || 'Sepolia'}<br>
        <strong>Date:</strong> ${data.registration_date ? new Date(data.registration_date).toLocaleDateString() : 'N/A'}
      `;
    } else {
      resultBox.className = 'result unverified';
      resultTitle.textContent = 'âœ— Not Verified / Revoked';
      resultDetails.textContent = data.message || 'No provenance record found on blockchain.';
    }
    resultBox.style.display = 'block';
  } catch (err) {
    resultBox.className = 'result unverified';
    resultTitle.textContent = 'Error connecting to API';
    resultDetails.textContent = err.message;
    resultBox.style.display = 'block';
  }
});
