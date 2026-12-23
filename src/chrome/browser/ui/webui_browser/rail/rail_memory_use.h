#ifndef CHROME_BROWSER_UI_WEBUI_BROWSER_RAIL_RAIL_MEMORY_USE_H_
#define CHROME_BROWSER_UI_WEBUI_BROWSER_RAIL_RAIL_MEMORY_USE_H_

#include <cstdint>

#include "base/functional/callback_forward.h"

namespace rail {

void MeasureMemoryUse(base::OnceCallback<void(uint32_t megabytes)> callback);

}

#endif  // CHROME_BROWSER_UI_WEBUI_BROWSER_RAIL_RAIL_MEMORY_USE_H_
