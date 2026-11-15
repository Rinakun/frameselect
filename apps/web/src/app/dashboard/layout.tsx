import { redirect } from "next/navigation";
import { DashboardNav } from "@/components/dashboard-nav";
import { requireTenantContext } from "@/lib/session";

export default async function DashboardLayout({children}:{children:React.ReactNode}){let context;try{context=await requireTenantContext()}catch{redirect("/login")}const role=(context.session.user as typeof context.session.user&{platformRole?:string}).platformRole;const admins=(process.env.PLATFORM_ADMIN_EMAILS??"").toLowerCase().split(",");return <div className="min-h-screen bg-[#fffdf8]"><DashboardNav tenantName={context.membership.tenantName} isAdmin={role==="platform_admin"||admins.includes(context.session.user.email.toLowerCase())}/><main className="lg:ml-64"><div className="page-shell max-w-[1280px] py-8 sm:py-12">{children}</div></main></div>}
