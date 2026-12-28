// Fixed post-login return, only when the operator followed the sign-in button.
// No bank details, external redirect or credentials in this URL.
if (location.search === '?bank=1' && !location.hash) {
  const begin = async () => {
    const auth = window.moneyRebootAuthClient?.auth;
    if (!auth) return;
    const recovery = () =>
      window.moneyRebootRecoveryPending?.() || localStorage.getItem('money-reboot-password-recovery-v1');
    const resume = (s) => {
      if (s?.user?.id && !s.user.is_anonymous && !recovery()) location.replace('/bank.html');
    };
    auth.onAuthStateChange((event, s) => {
      if (event === 'SIGNED_IN') setTimeout(() => resume(s), 0);
    });
    const { data, error } = await auth.getSession();
    if (error || recovery()) return;
    if (data.session) resume(data.session);
    else if (!document.querySelector('dialog[open]')) document.getElementById('mr-account-open')?.click();
  };
  if (document.readyState === 'complete') begin();
  else window.addEventListener('load', begin, { once: true });
}
