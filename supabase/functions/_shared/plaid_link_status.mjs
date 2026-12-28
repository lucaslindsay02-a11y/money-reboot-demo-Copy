// /link/token/get can omit link_sessions until the first Link session starts.
// This case is only a waiting state. It cannot select an Item or authorize exchange.
export function awaitingFirstSession(reply, expectedLink, now = Date.now()) {
  if (!reply || reply.link_token !== expectedLink || typeof expectedLink !== 'string' ||
      typeof reply.created_at !== 'string' || typeof reply.expiration !== 'string' ||
      ['link_sessions','results','public_token','on_success','on_exit'].some(k => Object.hasOwn(reply, k)))
    return false;
  const start = Date.parse(reply.created_at);
  const end = Date.parse(reply.expiration);
  return start <= now + 30000 && start < end && end > now;
}
