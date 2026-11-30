import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
const cors=(origin:string|null)=>{const allowed=new Set(["https://mphatsodraw-git.vercel.app","http://localhost:3000","http://127.0.0.1:5500"]);return {"Access-Control-Allow-Origin":origin&&allowed.has(origin)?origin:"https://mphatsodraw-git.vercel.app","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS","Vary":"Origin"};};
const json=(body:unknown,status=200,headers:Record<string,string>={})=>new Response(JSON.stringify(body),{status,headers:{...headers,"Content-Type":"application/json"}});
const sha=async(value:string)=>{const d=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(value));return Array.from(new Uint8Array(d),b=>b.toString(16).padStart(2,"0")).join("");};
const clean=(v:unknown,max:number)=>typeof v==="string"?v.trim().slice(0,max):"";
Deno.serve(async(req)=>{
 const headers=cors(req.headers.get("origin"));if(req.method==="OPTIONS")return new Response("ok",{headers});if(req.method!=="POST")return json({error:"POST only"},405,headers);
 try{
  const body=await req.json(),token=body.token;
  if(typeof token!=="string"||! /^[a-f0-9]{64}$/.test(token))return json({error:"Invalid wishlist link."},400,headers);
  const supabase=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const limited=await supabase.rpc("consume_draw_rate_limit",{p_key:await sha("wishlist:"+token),p_limit:40});
  if(limited.error)throw limited.error;if(limited.data!==true)return json({error:"Too many wishlist requests. Please wait and try again."},429,headers);
  const {data:row,error}=await supabase.from("participant_wishlists").select("id,items,participant_id").eq("edit_token_hash",await sha(token)).single();
  if(error||!row)return json({error:"This wishlist link is invalid or has expired."},404,headers);
  if(body.action==="read")return json({items:row.items},200,headers);
  if(body.action!=="save")return json({error:"Choose read or save."},400,headers);
  const source=body.items&&typeof body.items==="object"?body.items:{};
  const ideas=Array.isArray(source.ideas)?source.ideas.slice(0,8).map((x:unknown)=>clean(x,120)).filter(Boolean):[];
  const items={ideas,interests:clean(source.interests,500),favourite_colours:clean(source.favourite_colours,200),avoid:clean(source.avoid,500)};
  const {error:updateError}=await supabase.from("participant_wishlists").update({items,updated_at:new Date().toISOString()}).eq("id",row.id);
  if(updateError)throw updateError;
  return json({ok:true,items},200,headers);
 }catch(e){console.error(e);return json({error:"Wishlist could not be saved. Please try again."},500,headers);}
});