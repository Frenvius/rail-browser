#include "chrome/browser/ui/webui_browser/rail/rail_memory_use.h"

#include <memory>
#include <utility>

#include "base/functional/bind.h"
#include "base/process/process_handle.h"
#include "services/resource_coordinator/public/cpp/memory_instrumentation/global_memory_dump.h"
#include "services/resource_coordinator/public/cpp/memory_instrumentation/memory_instrumentation.h"

namespace rail {

namespace {

constexpr uint64_t kKilobytesPerMegabyte = 1024;

uint32_t PrivateMegabytes(
    memory_instrumentation::mojom::RequestOutcome outcome,
    std::unique_ptr<memory_instrumentation::GlobalMemoryDump> dump) {
  if (!dump) {
    return 0;
  }
  uint64_t kilobytes = 0;
  for (const auto& process : dump->process_dumps()) {
    kilobytes += process.os_dump().private_footprint_kb;
  }
  return static_cast<uint32_t>(kilobytes / kKilobytesPerMegabyte);
}

}

void MeasureMemoryUse(base::OnceCallback<void(uint32_t megabytes)> callback) {
  auto* instrumentation =
      memory_instrumentation::MemoryInstrumentation::GetInstance();
  if (!instrumentation) {
    std::move(callback).Run(0);
    return;
  }
  instrumentation->RequestPrivateMemoryFootprint(
      base::kNullProcessId,
      base::BindOnce(&PrivateMegabytes).Then(std::move(callback)));
}

}
