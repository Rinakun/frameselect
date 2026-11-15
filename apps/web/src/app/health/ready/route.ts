import { sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@frameselect/db";
export const dynamic="force-dynamic";
export async function GET(){try{await db.execute(sql`select 1`);return NextResponse.json({status:"ready"},{headers:{"Cache-Control":"no-store"}})}catch(error){console.error(JSON.stringify({level:"error",event:"readiness_failed",error:String(error)}));return NextResponse.json({status:"not_ready"},{status:503,headers:{"Cache-Control":"no-store"}})}}
