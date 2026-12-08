"""Verify live Auth container wiring and an independent SMTP capture.
Never dump container configuration, credentials, tokens or mail content.
"""
import email.message
import json
import os
import pathlib
import smtplib
import subprocess
import sys
import time
import tomllib
import urllib.parse
import urllib.request
import uuid

def require(ok, code):
    if not ok:
        raise RuntimeError(code)

def run():
    require(os.environ.get("GITHUB_ACTIONS") == "true", "not-ci")
    root = pathlib.Path(sys.argv[1]).resolve(strict=True)
    runner = pathlib.Path(os.environ["RUNNER_TEMP"]).resolve(strict=True)
    require(root.parent == runner and root.name.startswith("civil-local-"), "not-disposable")
    config = tomllib.loads((root / "supabase" / "config.toml").read_text())
    status = json.loads((root / "status.json").read_text())
    project = config["project_id"]
    auth_name = "supabase_auth_" + project
    mail_name = "supabase_inbucket_" + project
    def inspect(name):
        data = subprocess.check_output(["docker","inspect",name], stderr=subprocess.DEVNULL, timeout=15)
        return json.loads(data)[0]
    auth = inspect(auth_name)
    mail = inspect(mail_name)
    require(auth["State"]["Running"] and mail["State"]["Running"],"auth-or-catcher-not-running")
    env = dict(item.split("=",1) for item in auth["Config"]["Env"] if "=" in item)
    require(env.get("GOTRUE_MAILER_AUTOCONFIRM") == "false","auth-autoconfirm-not-disabled")
    require(env.get("GOTRUE_EXTERNAL_EMAIL_ENABLED") == "true","auth-email-signup-disabled")
    require(env.get("GOTRUE_SMTP_HOST") in (mail_name,"inbucket"),"auth-smtp-not-local-catcher")
    require(env.get("GOTRUE_SMTP_PORT") == "1025","auth-smtp-port-mismatch")
    require(not env.get("GOTRUE_SMTP_USER") and not env.get("GOTRUE_SMTP_PASS"),"unexpected-smtp-credentials")
    for kind, subject in (("CONFIRMATION","CIVIL email confirmation"),("RECOVERY","CIVIL password recovery")):
        require(env.get("GOTRUE_MAILER_SUBJECTS_"+kind) == subject,"auth-template-subject-"+kind.lower())
        target=urllib.parse.urlsplit(env.get("GOTRUE_MAILER_TEMPLATES_"+kind,""))
        # Report only fixed categories, never raw environment or URL values.
        host_class = ("expected-kong" if target.hostname in ("supabase_kong_"+project,"kong")
                      else "loopback" if target.hostname in ("localhost","127.0.0.1")
                      else "missing" if not target.hostname else "other")
        path_class = ("email-html" if target.path.startswith("/email/") and target.path.endswith(".html")
                      else "empty" if not target.path else "other")
        print("Auth template route diagnostic:", kind,
              "present="+str(bool(env.get("GOTRUE_MAILER_TEMPLATES_"+kind))),
              "scheme="+("http" if target.scheme=="http" else "https" if target.scheme=="https" else "other"),
              "host="+host_class,
              "port="+(str(target.port) if target.port is not None else "default"),
              "path="+path_class, "segments="+str(target.path.count("/")),
              "userinfo="+str(bool(target.username or target.password)),
              "query="+str(bool(target.query)), "fragment="+str(bool(target.fragment)), flush=True)
        # Check the actual internal route and exact template bytes, rather than
        # assuming a CLI-specific path or port. No external hosts or redirects.
        require(target.scheme=="http" and target.hostname in ("supabase_kong_"+project,"kong") and target.port in (None, 8000, 8088) and not target.username and not target.password and not target.query and not target.fragment and target.path.startswith("/email/") and target.path.count("/")==2 and target.path.endswith(".html"),"auth-template-route-"+kind.lower())
        expected=(root / "supabase" / "templates" / (kind.lower()+".html")).read_bytes()
        # Resolve the approved internal gateway through Docker inspection,
        # not through external DNS. Require a shared Docker network.
        gateway=inspect("supabase_kong_"+project)
        shared=set(auth["NetworkSettings"]["Networks"]) & set(gateway["NetworkSettings"]["Networks"])
        require(len(shared)==1,"auth-gateway-network")
        ip=gateway["NetworkSettings"]["Networks"][next(iter(shared))]["IPAddress"]
        import ipaddress
        require(ipaddress.ip_address(ip).is_private,"auth-gateway-ip")
        # Direct connection to the isolated gateway, with no redirect or proxy.
        url="http://"+ip+":"+str(target.port or 80)+target.path
        class RejectRedirect(urllib.request.HTTPRedirectHandler):
            def redirect_request(self,*args,**kwargs):
                return None
        gateway_opener=urllib.request.build_opener(urllib.request.ProxyHandler({}),RejectRedirect())
        with gateway_opener.open(url,timeout=5) as response:
            require(response.status==200 and response.read(len(expected)+1)==expected,"auth-template-content-"+kind.lower())
    bindings=mail["NetworkSettings"]["Ports"].get("1025/tcp") or []
    require(any(x.get("HostPort")=="54325" for x in bindings),"smtp-probe-port-not-published")
    raw=next((status[k] for k in ("MAILPIT_URL","mailpit_url","INBUCKET_URL","inbucket_url","LOCAL_SMTP_URL","local_smtp_url") if status.get(k)),None)
    require(raw,"mailpit-status-missing")
    endpoint=urllib.parse.urlsplit(raw)
    require(endpoint.scheme=="http" and endpoint.hostname in ("127.0.0.1","localhost") and endpoint.port and not endpoint.username and not endpoint.password,"mailpit-nonlocal")
    recipient="civil-probe-"+str(uuid.uuid4())+"@example.test"
    msg=email.message.EmailMessage()
    msg["From"]="civil-probe@example.test"
    msg["To"]=recipient
    msg["Subject"]="CIVIL isolated SMTP probe"
    msg.set_content("Synthetic probe. No credentials.")
    with smtplib.SMTP("127.0.0.1",54325,timeout=10) as smtp:
        smtp.send_message(msg)
    # Use only the local catcher; reject HTTP redirects.
    class NoRedirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self,*args,**kwargs):
            return None
    opener=urllib.request.build_opener(urllib.request.ProxyHandler({}),NoRedirect())
    address=endpoint.scheme+"://"+endpoint.netloc+"/api/v1/messages?limit=100"
    for _ in range(40):
        with opener.open(address,timeout=5) as response:
            data=json.load(response)
        rows=data.get("messages") or []
        if any(m.get("Subject")==msg["Subject"] and any(a.get("Address")==recipient for a in (m.get("To") or [])) for m in rows):
            print("PASS CIVIL running Auth email settings, local SMTP route and independent captured SMTP probe")
            return
        time.sleep(.25)
    require(False,"smtp-probe-not-visible")
if __name__=="__main__":
    try:
        run()
    except RuntimeError as error:
        # Only fixed codes constructed above are emitted.
        print("FAIL CIVIL local email preflight: "+str(error),file=sys.stderr)
        sys.exit(1)
    except Exception as error:
        print("FAIL CIVIL local email preflight: "+type(error).__name__,file=sys.stderr)
        sys.exit(1)
