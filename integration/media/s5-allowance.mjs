// Trusted server/main adapter only. The existing private controller capability
// carries metadata, never provider tokens. S5 owns the single durable balance.
export function schedulerAllowance(request){
  const invoke=async q=>{
    const receipt=await request(q);
    if(receipt?.ok!==true)throw Error('S5 allowance operation refused or uncertain');
    return receipt.result;
  };
  return {
    reserve:q=>invoke({...q,op:'grantReserve'}),
    uncertain:id=>invoke({op:'grantUncertain',id,operationId:id}),
    settle:(id,proof)=>{
      if(proof?.operationId!==id||proof.confirmedRetirement!==true)throw Error('Confirmed retirement required');
      return invoke({op:'grantSettle',id,operationId:id,confirmedRetirement:true});
    },
  };
}
