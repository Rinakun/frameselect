import type { Metadata } from "next";
import { cookies } from "next/headers";
import { and, eq, gt, isNull } from "drizzle-orm";
import { sha256 } from "@frameselect/core";
import { accessSessions, galleries } from "@frameselect/db/schema";
import { lookupGalleryScope, withTenant } from "@frameselect/db";
import { notFound } from "next/navigation";
import { CLIENT_COOKIE } from "@/lib/client-session";
import { GalleryExperience } from "./gallery-experience";

export const metadata:Metadata={title:"Galeri foto",robots:{index:false,follow:false,noarchive:true}};
export default async function PublicGalleryPage({params}:{params:Promise<{token:string}>}){const {token}=await params;const scope=await lookupGalleryScope(sha256(token));if(!scope)notFound();const sessionToken=(await cookies()).get(CLIENT_COOKIE)?.value;const data=await withTenant(scope.tenantId,async tx=>{const gallery=(await tx.select({title:galleries.title,clientName:galleries.clientName,maxSelections:galleries.maxSelections,expiresAt:galleries.expiresAt,lockedAt:galleries.lockedAt,submittedAt:galleries.submittedAt,status:galleries.status}).from(galleries).where(eq(galleries.id,scope.galleryId)).limit(1))[0];let authenticated=false;if(sessionToken){const row=await tx.select({id:accessSessions.id}).from(accessSessions).where(and(eq(accessSessions.galleryId,scope.galleryId),eq(accessSessions.tokenHash,sha256(sessionToken)),gt(accessSessions.expiresAt,new Date()),isNull(accessSessions.revokedAt))).limit(1);authenticated=!!row[0]}return {gallery,authenticated}});if(!data.gallery)notFound();return <GalleryExperience token={token} metadata={{...data.gallery,expiresAt:data.gallery.expiresAt.toISOString(),lockedAt:data.gallery.lockedAt?.toISOString()??null,submittedAt:data.gallery.submittedAt?.toISOString()??null}} initialAuthenticated={data.authenticated}/>}
