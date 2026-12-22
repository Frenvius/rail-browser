#ifndef CHROME_BROWSER_RAIL_CONTENT_BLOCKER_CONTENT_BLOCKER_PROXY_H_
#define CHROME_BROWSER_RAIL_CONTENT_BLOCKER_CONTENT_BLOCKER_PROXY_H_

#include <optional>
#include <string>
#include <string_view>

#include "content/public/browser/content_browser_client.h"
#include "mojo/public/cpp/bindings/pending_remote.h"
#include "services/network/public/mojom/web_transport.mojom.h"
#include "services/network/public/mojom/websocket.mojom.h"

class GURL;
class Profile;

namespace content {
class BrowserContext;
class RenderFrameHost;
}

namespace net {
class IsolationInfo;
}

namespace network {
class URLLoaderFactoryBuilder;
}

namespace rail {

bool HasUblockOrigin(Profile* profile);

bool IsFilteringActive(Profile* profile, std::string_view site);

bool ShouldFilterWebSockets(content::RenderFrameHost* frame);

bool MaybeBlockWebSocket(
    content::RenderFrameHost* frame,
    const GURL& url,
    mojo::PendingRemote<network::mojom::WebSocketHandshakeClient>& client);

void ConnectWebSocket(
    content::ContentBrowserClient::WebSocketFactory factory,
    const GURL& url,
    const std::optional<std::string>& user_agent,
    mojo::PendingRemote<network::mojom::WebSocketHandshakeClient> client,
    content::ContentBrowserClient::WebSocketOptions options);

bool MaybeBlockWebTransport(
    content::RenderFrameHost* frame,
    const GURL& url,
    mojo::PendingRemote<network::mojom::WebTransportHandshakeClient>& client,
    content::ContentBrowserClient::WillCreateWebTransportCallback& callback);

void MaybeProxyForContentBlocker(
    content::BrowserContext* browser_context,
    content::RenderFrameHost* frame,
    content::ContentBrowserClient::URLLoaderFactoryType type,
    const net::IsolationInfo& isolation_info,
    network::URLLoaderFactoryBuilder& factory_builder);

}

#endif
