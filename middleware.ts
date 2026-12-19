import { NextRequest, NextResponse } from "next/server";
export function middleware(request:NextRequest){
  // The login page must be reachable without a session; otherwise middleware
  // redirects it to itself forever. Every data/API route validates sessions.
  if(request.nextUrl.pathname === "/admin/login" || request.cookies.has("admin_session"))return NextResponse.next();
  const login=new URL("/admin/login",request.url);
  login.searchParams.set("next",request.nextUrl.pathname);
  return NextResponse.redirect(login);
}
export const config={matcher:["/admin/:path*"]};
