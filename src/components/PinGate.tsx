import { useEffect, useState } from 'react';
import { sbClient } from '../services/supabaseClient';

export function PinGate({ onSuccess, onCancel }: { onSuccess: () => void; onCancel: () => void }) {
  const [hasPin, setHasPin] = useState<boolean | null>(null);
  const [pin, setPin] = useState('');
  const [first, setFirst] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [blink, setBlink] = useState({ key: '', n: 0 });

  useEffect(() => {
    void sbClient().rpc('sm_pin_status').then(({ data, error }) =>
      error ? setMsg('Sila jalankan supabase/update_2027.sql') : setHasPin(Boolean(data)));
  }, []);

  async function submit(code: string) {
    if (!hasPin && !first) { setFirst(code); setPin(''); return; }
    if (!hasPin && code !== first) { setFirst(''); setPin(''); setMsg('PIN tidak sepadan'); return; }
    setBusy(true);
    const { data, error } = await sbClient().rpc(hasPin ? 'sm_pin_verify' : 'sm_pin_set', { p_pin: code });
    setBusy(false);
    setPin('');
    if (!error && data) onSuccess();
    else setMsg(error?.message || 'PIN salah');
  }

  function press(k: string) {
    setBlink((b) => ({ key: k, n: b.n + 1 }));
    if (hasPin === null || busy) return;
    if (k === '⌫') return setPin(pin.slice(0, -1));
    const next = pin + k;
    setPin(next);
    setMsg('');
    if (next.length === 4) void submit(next);
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center gap-5">
      <style>{'@keyframes pinblink{0%,50%,100%{background:#fff}25%,75%{background:#10b981}}'}</style>
      <h1 className="text-sm font-bold">{hasPin ? 'Masukkan PIN 4 digit' : first ? 'Sahkan PIN' : 'Tetapkan PIN 4 digit'}</h1>
      <div className="flex gap-3">
        {[0, 1, 2, 3].map((i) => <span key={i} className={`w-3.5 h-3.5 rounded-full ${i < pin.length ? 'bg-emerald-600' : 'bg-slate-300'}`} />)}
      </div>
      <p className="text-xs text-rose-600 h-4">{msg}</p>
      <div className="grid grid-cols-3 gap-4">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', '⌫'].map((k) => k ? (
          <button key={k + (blink.key === k ? blink.n : '')} type="button" onClick={() => press(k)}
            style={blink.key === k ? { animation: 'pinblink .5s' } : undefined}
            className="w-16 h-16 rounded-full bg-white border border-slate-300 text-xl font-bold">{k}</button>
        ) : <span key="gap" />)}
      </div>
      <button type="button" onClick={onCancel} className="text-xs text-slate-500 underline">Log Keluar</button>
    </div>
  );
}
