import { useEffect, useState } from 'react';
import { addClient, addUser, getUsers, updateUser } from '../api.js';

const ROLE_LABELS = { admin: 'Administrator', staff: 'Staff' };
const NEW_USER = { name: '', email: '', password: '', role: 'staff', clientIds: [] };

export default function Admin({ clients, onClientsChanged }) {
  const [users, setUsers] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [newClient, setNewClient] = useState({ name: '', gstin: '' });
  const [newUser, setNewUser] = useState(NEW_USER);
  // The user whose access is being changed, with the form's current values.
  const [editing, setEditing] = useState(null);

  const loadUsers = () => getUsers().then(setUsers).catch((e) => setError(e.message));
  useEffect(() => {
    loadUsers();
  }, []);

  // Runs a change, then shows what happened in place of any earlier message.
  async function run(action, done) {
    setError('');
    setNotice('');
    try {
      await action();
      setNotice(done);
      return true;
    } catch (e) {
      setError(e.message);
      return false;
    }
  }

  async function handleAddClient(event) {
    event.preventDefault();
    if (await run(() => addClient(newClient), `Added ${newClient.name}.`)) {
      setNewClient({ name: '', gstin: '' });
      onClientsChanged();
    }
  }

  async function handleAddUser(event) {
    event.preventDefault();
    if (await run(() => addUser(newUser), `Added ${newUser.name}.`)) {
      setNewUser(NEW_USER);
      loadUsers();
    }
  }

  async function handleSaveUser(event) {
    event.preventDefault();
    const { id, name, role, clientIds, password } = editing;
    if (await run(() => updateUser(id, { role, clientIds, ...(password ? { password } : {}) }), `Saved ${name}.`)) {
      setEditing(null);
      loadUsers();
    }
  }

  const clientNames = (user) =>
    user.role === 'admin'
      ? 'All clients'
      : clients.filter((client) => user.clientIds.includes(client.id)).map((client) => client.name).join(', ') || 'None assigned';

  return (
    <>
      {error && <p className="error" role="alert">{error}</p>}
      {notice && <p className="notice" role="status">{notice}</p>}

      <section className="panel">
        <h2>Clients</h2>
        {clients.length === 0 ? (
          <p className="empty">No clients yet. Add the first one below.</p>
        ) : (
          <table className="grid">
            <thead><tr><th>Name</th><th>GSTIN</th></tr></thead>
            <tbody>
              {clients.map((client) => (
                <tr key={client.id}><td>{client.name}</td><td>{client.gstin}</td></tr>
              ))}
            </tbody>
          </table>
        )}
        <form className="inline-form" onSubmit={handleAddClient}>
          <h3>Add a client</h3>
          <div className="field">
            <label htmlFor="client-name">Name</label>
            <input id="client-name" required value={newClient.name} onChange={(e) => setNewClient({ ...newClient, name: e.target.value })} />
          </div>
          <div className="field">
            <label htmlFor="client-gstin">GSTIN</label>
            <input id="client-gstin" required maxLength={15} value={newClient.gstin} onChange={(e) => setNewClient({ ...newClient, gstin: e.target.value.toUpperCase() })} />
          </div>
          <button className="primary">Add client</button>
        </form>
      </section>

      <section className="panel">
        <h2>Staff</h2>
        <p className="hint">Staff see only the clients assigned to them. Administrators see every client and manage this page.</p>
        {!users ? (
          <p className="empty">Loading…</p>
        ) : (
          <table className="grid">
            <thead><tr><th>Name</th><th>Email address</th><th>Role</th><th>Clients</th><th><span className="visually-hidden">Change</span></th></tr></thead>
            <tbody>
              {users.map((user) => (
                <tr key={user.id}>
                  <td>{user.name}</td>
                  <td>{user.email}</td>
                  <td>{ROLE_LABELS[user.role]}</td>
                  <td>{clientNames(user)}</td>
                  <td><button className="link" onClick={() => setEditing({ ...user, password: '' })}>Change access</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {editing && (
          <form className="inline-form" onSubmit={handleSaveUser}>
            <h3>Change access for {editing.name}</h3>
            <UserAccess idPrefix="edit" value={editing} onChange={setEditing} clients={clients} />
            <div className="field">
              <label htmlFor="edit-password">New password (leave empty to keep the current one)</label>
              <input id="edit-password" type="password" autoComplete="new-password" minLength={10} value={editing.password} onChange={(e) => setEditing({ ...editing, password: e.target.value })} />
            </div>
            <button className="primary">Save</button>
            <button type="button" onClick={() => setEditing(null)}>Cancel</button>
          </form>
        )}

        <form className="inline-form" onSubmit={handleAddUser}>
          <h3>Add a user</h3>
          <div className="field">
            <label htmlFor="user-name">Name</label>
            <input id="user-name" required value={newUser.name} onChange={(e) => setNewUser({ ...newUser, name: e.target.value })} />
          </div>
          <div className="field">
            <label htmlFor="user-email">Email address</label>
            <input id="user-email" type="email" required autoComplete="off" value={newUser.email} onChange={(e) => setNewUser({ ...newUser, email: e.target.value })} />
          </div>
          <div className="field">
            <label htmlFor="user-password">Password (at least 10 characters)</label>
            <input id="user-password" type="password" required minLength={10} autoComplete="new-password" value={newUser.password} onChange={(e) => setNewUser({ ...newUser, password: e.target.value })} />
          </div>
          <UserAccess idPrefix="new" value={newUser} onChange={setNewUser} clients={clients} />
          <button className="primary">Add user</button>
        </form>
      </section>
    </>
  );
}

/** The role and, for staff, the assigned clients. Shared by the add and change forms. */
function UserAccess({ idPrefix, value, onChange, clients }) {
  const toggle = (clientId) =>
    onChange({
      ...value,
      clientIds: value.clientIds.includes(clientId)
        ? value.clientIds.filter((id) => id !== clientId)
        : [...value.clientIds, clientId],
    });
  return (
    <>
      <div className="field">
        <label htmlFor={`${idPrefix}-role`}>Role</label>
        <select id={`${idPrefix}-role`} value={value.role} onChange={(e) => onChange({ ...value, role: e.target.value })}>
          <option value="staff">Staff</option>
          <option value="admin">Administrator</option>
        </select>
      </div>
      {value.role === 'staff' && (
        <fieldset className="field wide">
          <legend>Clients</legend>
          {clients.map((client) => (
            <label key={client.id} className="check">
              <input type="checkbox" checked={value.clientIds.includes(client.id)} onChange={() => toggle(client.id)} />
              {client.name}
            </label>
          ))}
        </fieldset>
      )}
    </>
  );
}
