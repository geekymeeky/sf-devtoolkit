(function() {
  // Prevent multiple injections
  if (document.getElementById('sf-devtoolkit-fab')) return;

  const fab = document.createElement('div');
  fab.id = 'sf-devtoolkit-fab';
  fab.title = 'Open SF DevToolkit';
  
  // Custom brand logo icon (Cloud with data brackets)
  fab.innerHTML = `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 240" style="width: 18px; height: 18px; transform: translateY(-1px) scale(1.15);">
      <path d="M158.5 85C154.8 63.8 136.4 48 114 48C95.2 48 79.1 59.4 71.8 75.6C49.9 77.8 32 96.2 32 119C32 143.3 51.7 163 76 163H158C178.4 163 195 146.4 195 126C195 106.6 180.1 90.7 161.2 86.8C160.4 86.1 159.5 85.5 158.5 85Z" fill="#FFFFFF"/>
      <path d="M100 135L75 110L100 85M130 135L155 110L130 85" stroke="#0176D3" stroke-width="16" stroke-linecap="round" stroke-linejoin="round" fill="none" />
      <path d="M115 75L105 145" stroke="#0176D3" stroke-width="16" stroke-linecap="round" fill="none" />
    </svg>
  `;

  fab.addEventListener('click', () => {
    chrome.runtime.sendMessage({ action: "openDevToolkit" });
  });

  document.body.appendChild(fab);
})();
