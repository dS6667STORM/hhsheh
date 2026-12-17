{
    http_port 8081
    on_demand_tls {
        ask http://127.0.0.1:5555/ok
    }
}

http://127.0.0.1:5555 {
    respond "ok" 200
}

16.59.169.64 {
    tls {
        issuer acme {
            profile shortlived
            disable_http_challenge
        }
    }
    handle /wisp/* {
        uri strip_prefix /wisp
        reverse_proxy 127.0.0.1:4200
    }
    handle {
        reverse_proxy 127.0.0.1:8787
    }
}

https:// {
    tls {
        on_demand
    }
    handle /wisp/* {
        uri strip_prefix /wisp
        reverse_proxy 127.0.0.1:4200
    }
    handle {
        reverse_proxy 127.0.0.1:8787
    }
}

