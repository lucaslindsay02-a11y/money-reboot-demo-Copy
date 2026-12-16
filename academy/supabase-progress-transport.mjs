// Staging integration only. Never wire into the public learner preview until
// database privileges, verified parental consent, paid entitlement, and privacy
// review are complete. Uses the signed-in user's client, never a service key.
import {validateSequentialProgress} from "./progress.mjs";
const uuid=x=>typeof x==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
const fail=code=>Object.assign(new Error(code),{code});
export function createAcademySupabaseTransport({client,catalog}){
 if(!client?.auth?.getUser||typeof client.rpc!=="function")throw fail("invalid_client");
 let pinned=null,epoch=0;
 function clear(){pinned=null;epoch++;}
 async function identity(){
  const {data,error}=await client.auth.getUser();
  if(error||!uuid(data?.user?.id)||data.user.is_anonymous!==false)throw fail("verified_account_required");
  if(pinned!==null&&pinned!==data.user.id)throw fail("account_changed");
  return data.user.id;
 }
 async function invoke(name,args={}){
  const generation=epoch,user=await identity();
  if(generation!==epoch)throw fail("session_changed");
  if(pinned!==null&&pinned!==user)throw fail("account_changed");
  pinned=user;
  // Bind the already verified account to the actual database request. The
  // server compares this to auth.uid(), never authorizes based on this value.
  const response=await client.rpc(name,{...args,p_expected_owner:user});
  if(generation!==epoch||await identity()!==user||generation!==epoch)throw fail("session_changed");
  if(response.error)throw fail("request_failed");
  return response.data;
 }
 function checked(slot,revision){
  if(!uuid(slot)||(revision!==undefined&&!uuid(revision)))throw fail("invalid_slot_or_revision");
 }
 function row(data,slot){
  if(!Array.isArray(data)||data.length!==1||!uuid(data[0].slot_id)||!uuid(data[0].revision)||(slot&&data[0].slot_id!==slot))throw fail("missing_or_conflicting_record");
  return {slot:data[0].slot_id,revision:data[0].revision,progress:validateSequentialProgress(data[0].progress,catalog)};
 }
 async function list(){
  const data=await invoke("academy_list_slots");
  if(!Array.isArray(data)||data.length>6||data.some(x=>!uuid(x.slot_id)||!uuid(x.revision)||!Number.isInteger(x.slot_number)||x.slot_number<1||x.slot_number>6)||new Set(data.map(x=>x.slot_id)).size!==data.length||new Set(data.map(x=>x.slot_number)).size!==data.length)throw fail("invalid_response");
  return data.map(x=>({slot:x.slot_id,number:x.slot_number,revision:x.revision}));
 }
 async function create(number){
  if(!Number.isInteger(number)||number<1||number>6)throw fail("invalid_slot_number");
  const result=await invoke("academy_create_slot",{p_number:number});
  if(result?.[0]?.slot_number!==number)throw fail("invalid_response");
  return row(result);
 }
 async function read({slot}){checked(slot);return row(await invoke("academy_read_slot",{p_slot:slot}),slot);}
 async function save({slot,expectedRevision,progress}){
  if(!uuid(expectedRevision))throw fail("invalid_slot_or_revision");
  checked(slot,expectedRevision);
  const p=validateSequentialProgress(progress,catalog);
  const result=row(await invoke("academy_save_slot",{p_slot:slot,p_expected_revision:expectedRevision,p_progress:p}),slot);
  if(result.revision===expectedRevision)throw fail("revision_not_advanced");
  return result;
 }
 async function remove({slot,expectedRevision}){
  if(!uuid(expectedRevision))throw fail("invalid_slot_or_revision");
  checked(slot,expectedRevision);
  const deleted=await invoke("academy_remove_slot",{p_slot:slot,p_expected_revision:expectedRevision});
  if(deleted!==true)throw fail("deletion_unconfirmed");
  return {deleted:true};
 }
 return Object.freeze({list,create,read,save,remove,clear});
}
