import { useEffect, useState } from 'react';
import { getClients, getMe, setSignedOutHandler, signOut } from './api.js';
import Admin from './views/Admin.jsx';
import Dashboard from './views/Dashboard.jsx';
import Exports from './views/Exports.jsx';
import Inbox from './views/Inbox.jsx';
import Login from './views/Login.jsx';
import Review from './views/Review.jsx';

const TABS = [
  ['dashboard', 'Dashboard'],
  ['inbox', 'Inbox'],
  ['exports', 'Exports'],
];

// The address after # decides the screen, so reload and the back button work:
// #/dashboard, #/inbox, #/inbox/needs_review, #/review/12, #/exports, #/admin
function readRoute() {
  const [view = 'dashboard', argument = null] = window.location.hash.replace(/^#\/?/, '').split('/');
  return { view: view || 'dashboard', argument };
}

export const goTo = (path) => {
  window.location.hash = `/${path}`;
};

export default function App() {
  // undefined while the session is being checked, null when nobody is signed in.
  const [user, setUser] = useState(undefined);

  useEffect(() => {
    setSignedOutHandler(() => setUser(null));
    getMe().then(setUser).catch(() => setUser(null));
  }, []);

  if (user === undefined) return <p className="empty app">Loading…</p>;
  if (user === null) return <Login onSignedIn={setUser} />;
  // The key gives each user a fresh workspace, so nothing from the previous user stays on screen.
  return <Workspace key={user.id} user={user} onSignOut={() => signOut().finally(() => setUser(null))} />;
}

function Workspace({ user, onSignOut }) {
  const [route, setRoute] = useState(readRoute);
  const [clients, setClients] = useState(null);
  const [clientId, setClientId] = useState(() => Number(localStorage.getItem('clientId')) || null);
  const [error, setError] = useState('');

  useEffect(() => {
    const onChange = () => setRoute(readRoute());
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);

  const loadClients = () =>
    getClients()
      .then((list) => {
        setClients(list);
        setClientId((current) => (list.some((client) => client.id === current) ? current : (list[0]?.id ?? null)));
      })
      .catch((e) => setError(e.message));

  useEffect(() => {
    loadClients();
  }, []);

  function chooseClient(id) {
    setClientId(id);
    localStorage.setItem('clientId', id);
  }

  const client = clients?.find((candidate) => candidate.id === clientId) ?? null;
  const activeTab = route.view === 'review' ? 'inbox' : route.view;

  let screen;
  if (error) screen = <p className="error" role="alert">{error}</p>;
  else if (!clients) screen = <p className="empty">Loading…</p>;
  else if (route.view === 'dashboard') screen = <Dashboard onOpen={(id, status) => { chooseClient(id); goTo(`inbox/${status ?? ''}`); }} />;
  else if (route.view === 'review') screen = <Review key={route.argument} documentId={Number(route.argument)} onClient={chooseClient} />;
  else if (route.view === 'admin' && user.role === 'admin') screen = <Admin clients={clients} onClientsChanged={loadClients} />;
  else if (!client) {
    screen = (
      <p className="empty">
        {user.role === 'admin'
          ? 'No clients have been set up yet. Add the first one under Admin.'
          : 'No clients are assigned to you yet. Ask an administrator to assign them.'}
      </p>
    );
  }
  else if (route.view === 'exports') screen = <Exports key={client.id} client={client} />;
  else screen = <Inbox key={client.id} client={client} status={route.argument} />;

  return (
    <div className="app">
      <header className="topbar">
        <h1>GST Invoice Inbox</h1>
        <nav aria-label="Main">
          {[...TABS, ...(user.role === 'admin' ? [['admin', 'Admin']] : [])].map(([view, label]) => (
            <a key={view} href={`#/${view}`} aria-current={activeTab === view ? 'page' : undefined}>{label}</a>
          ))}
        </nav>
        {clients && clients.length > 0 && (
          <label className="client-picker">
            Client
            <select value={clientId ?? ''} onChange={(e) => chooseClient(Number(e.target.value))} disabled={route.view === 'review'}>
              {clients.map((option) => (
                <option key={option.id} value={option.id}>{option.name}</option>
              ))}
            </select>
          </label>
        )}
        <span className="who">
          {user.name}
          <button className="link" onClick={onSignOut}>Sign out</button>
        </span>
      </header>
      {screen}
    </div>
  );
}
