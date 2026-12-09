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
import urllib.error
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
        # Resolve the configured hostname against the actual disposable Docker
        # network, including CLI-assigned aliases. Never resolve external DNS.
        import ipaddress
        import re
        require(target.scheme=="http" and target.hostname and target.port==8088
                and not target.username and not target.password and not target.query
                and not target.fragment and re.fullmatch(r"/email/[A-Za-z0-9_-]+\.html",target.path),
                "auth-template-route-"+kind.lower())
        expected=(root / "supabase" / "templates" / (kind.lower()+".html")).read_bytes()
        matches={}
        for network, auth_endpoint in auth["NetworkSettings"]["Networks"].items():
            require(network.startswith("supabase_network_") and network.endswith(project),"auth-network-not-disposable")
            info=json.loads(subprocess.check_output(["docker","network","inspect",network],stderr=subprocess.DEVNULL,timeout=15))[0]
            require(info["Id"]==auth_endpoint["NetworkID"],"auth-network-id")
            for container_id in (info.get("Containers") or {}):
                peer=inspect(container_id)
                peer_endpoint=peer["NetworkSettings"]["Networks"].get(network,{})
                names={peer["Name"].lstrip("/").lower()}
                names.update(str(x).lower() for x in (peer_endpoint.get("Aliases") or []))
                names.update(str(x).lower() for x in (peer_endpoint.get("DNSNames") or []))
                address=peer_endpoint.get("IPAddress")
                if address:
                    names.add(address)
                if target.hostname in names:
                    require(peer["State"]["Running"] and peer["Id"]!=auth["Id"] and peer["Id"]!=mail["Id"],
                            "auth-template-peer-invalid")
                    require(peer_endpoint.get("NetworkID")==info["Id"] and address and ipaddress.ip_address(address).is_private,
                            "auth-template-peer-address")
                    matches[peer["Id"]]=address
        require(len(matches)==1,"auth-template-peer-not-unique")
        ip=next(iter(matches.values()))
        # Direct connection to the isolated gateway, with no redirect or proxy.
        url="http://"+ip+":"+str(target.port or 80)+target.path
        class RejectRedirect(urllib.request.HTTPRedirectHandler):
            def redirect_request(self,*args,**kwargs):
                return None
        gateway_opener=urllib.request.build_opener(urllib.request.ProxyHandler({}),RejectRedirect())
        # Preserve the configured virtual host while pinning the connection to
        # the peer IP verified against the disposable Docker network.
        request=urllib.request.Request(url,headers={"Host":target.netloc})
        try:
            with gateway_opener.open(request,timeout=5) as response:
                require(response.status==200 and response.read(len(expected)+1)==expected,"auth-template-content-"+kind.lower())
        except urllib.error.HTTPError as error:
            raise RuntimeError("auth-template-http-"+kind.lower()+"-"+str(error.code)) from None
        print("PASS CIVIL exact served template "+kind.lower(),flush=True)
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
        try:
            with opener.open(address,timeout=5) as response:
                data=json.load(response)
        except urllib.error.HTTPError as error:
            raise RuntimeError("mail-capture-http-"+str(error.code)) from None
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
