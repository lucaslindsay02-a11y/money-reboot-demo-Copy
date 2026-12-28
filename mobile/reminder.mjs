// Nothing account-specific goes onto the device lock screen.
const id = 870102;
export async function reminderEnabled(api) {
  const { notifications } = await api.getPending();
  return notifications.some((n) => n.id === id);
}
export async function changeReminder(api, enabled) {
  if (enabled) {
    if ((await api.requestPermissions()).display !== 'granted') throw Error('permission');
    if (!(await reminderEnabled(api))) {
      await api.schedule({
        notifications: [
          {
            id,
            title: 'Money Reboot',
            body: 'Take a minute to check the week ahead.',
            schedule: { on: { weekday: 1, hour: 19, minute: 0, second: 0 }, repeats: true },
          },
        ],
      });
    }
  } else {
    await api.cancel({ notifications: [{ id }] });
  }
  if ((await reminderEnabled(api)) !== enabled) throw Error('verify');
  return enabled;
}
