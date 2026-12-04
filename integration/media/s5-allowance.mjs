// Trusted server/main adapter only. The existing private controller capability
// carries metadata, never provider tokens. S5 owns the single durable balance.
export function schedulerAllowance(request){
  const invoke=async q=>{
    const receipt=await request(q);
    if(receipt?.ok!==true)throw Error('S5 allowance operation refused or uncertain');
    return receipt.result;
  };
  return {
    reserve:async q=>{
      const receipt=await request({...q,op:'grantReserve'});
      if(receipt?.ok===false&&receipt.definitiveRefusal===true)return {approved:false,uncertain:false};
      if(receipt?.ok!==true)throw Error('S5 reservation outcome unknown');
      return receipt.result;
    },
    uncertain:id=>invoke({op:'grantUncertain',id,operationId:id}),
    revoke:(id,{localStopped=false}={})=>invoke({op:'grantAccessRevoked',id,operationId:id,accessRevoked:true,confirmedRetirement:localStopped}),
    settle:(id,proof)=>{
      if(proof?.operationId!==id||proof.confirmedRetirement!==true)throw Error('Confirmed retirement required');
      return invoke({op:'grantSettle',id,operationId:id,confirmedRetirement:true});
    },
  };
}
