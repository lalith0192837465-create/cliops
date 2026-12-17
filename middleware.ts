import { NextRequest, NextResponse } from "next/server";
export function middleware(request:NextRequest){
  // This only gates the admin shell; every data/API route independently validates
  // the expiring server-side session before returning or changing data.
  if(request.cookies.has("admin_session"))return NextResponse.next();
  const login=new URL("/admin/login",request.url);
  login.searchParams.set("next",request.nextUrl.pathname);
  return NextResponse.redirect(login);
}
export const config={matcher:["/admin/:path*"]};
