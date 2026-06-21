(function() {
  // Prevent multiple injections
  if (document.getElementById('sf-devtoolkit-fab')) return;

  const fab = document.createElement('div');
  fab.id = 'sf-devtoolkit-fab';
  fab.title = 'Open SF DevToolkit';
  
  // A simple toolkit / wrench icon
  fab.innerHTML = `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">
      <path d="M22.7 19l-9.1-9.1c.9-2.3.4-5-1.5-6.9-2-2-5-2.4-7.4-1.3L9 6 6 9 1.6 4.7C.5 7.1.9 10.1 2.9 12.1c1.9 1.9 4.6 2.4 6.9 1.5l9.1 9.1c.8.8 2.1.8 2.8 0l.9-.9c.9-.8.9-2.1.1-2.8zM7 10.5c-1.9 0-3.5-1.6-3.5-3.5s1.6-3.5 3.5-3.5 3.5 1.6 3.5 3.5-1.6 3.5-3.5 3.5z"/>
    </svg>
  `;

  fab.addEventListener('click', () => {
    chrome.runtime.sendMessage({ action: "openDevToolkit" });
  });

  document.body.appendChild(fab);
})();
