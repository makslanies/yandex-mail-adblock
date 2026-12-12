const tabList = document.querySelector('[role="tablist"]');
const tabs = Array.from(tabList.querySelectorAll('[role="tab"]'));
const panels = Array.from(document.querySelectorAll('[role="tabpanel"]'));

function selectTab(selected) {
  for (const tab of tabs) {
    const active = tab === selected;
    tab.setAttribute('aria-selected', String(active));
    tab.tabIndex = active ? 0 : -1;
  }
  for (const panel of panels) {
    panel.hidden = panel.getAttribute('aria-labelledby') !== selected.id;
  }
}

for (const tab of tabs) {
  tab.addEventListener('click', () => selectTab(tab));
}

tabList.addEventListener('keydown', event => {
  const index = tabs.indexOf(event.target);
  if (index === -1) return;

  const destinations = {
    ArrowLeft: (index + tabs.length - 1) % tabs.length,
    ArrowRight: (index + 1) % tabs.length,
    Home: 0,
    End: tabs.length - 1,
  };
  if (!Object.hasOwn(destinations, event.key)) return;

  event.preventDefault();
  const next = tabs[destinations[event.key]];
  selectTab(next);
  next.focus();
});
