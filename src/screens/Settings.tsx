import { supabase } from '../lib/supabase';
import { APP_VERSION } from '../config/app';

export function Settings({ email }: { email: string }) {
  return (
    <>
      <section class="card">
        <h2>Account</h2>
        <p>{email}</p>
        <button class="secondary" onClick={() => supabase!.auth.signOut()}>Sign out</button>
      </section>
      <section class="card">
        <h2>Coming next</h2>
        <p class="muted">Rules and constants, export and backup, Apple Health key.</p>
      </section>
      <p class="muted small">Version {APP_VERSION}</p>
    </>
  );
}
